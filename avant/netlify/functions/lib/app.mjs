// API do AVANT (rotas /api/*). Independente da plataforma: recebe um Request padrão e
// devolve um Response padrão, usando o armazenamento passado em `ctx.store`.

import {
  getJSON, putJSON, updateJSON,
} from "./store.mjs";
import { randomBytes } from "node:crypto";
import {
  passwordError, nameError, nameKey, normalizeName,
  hashPassword, verifyPassword, sha256, newToken, newId,
  cookieHeader, clearCookieHeader, readCookie,
  SESSION_DAYS, MAX_ATTEMPTS, LOCK_SECONDS,
} from "./security.mjs";
import { mergeCards } from "./team-merge.mjs";
import {
  cleanTaskInput, canSee, canManage, assigneeCanApply, TASK_LIMITS, checkSpan } from "./shared-tasks.mjs";

export const LIMITS = {
  json: 2 * 1024 * 1024, // corpo JSON
  file: 4 * 1024 * 1024, // anexos: 4 MB cada
  data: 5.5 * 1024 * 1024, // cópia do banco pessoal (limite de 6 MB das funções Netlify)
  cards: 3000,
};

const BOARD_KEY = "team/board";
const TASKS_KEY = "team/tasks";
const FIRST_ADMIN_KEY = "meta/first-admin";

const FILE_TYPES = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  mp4: "video/mp4", webm: "video/webm", pdf: "application/pdf",
  csv: "text/csv; charset=utf-8", md: "text/markdown; charset=utf-8",
  json: "application/json", txt: "text/plain; charset=utf-8",
};

export class ApiError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const noStore = { "cache-control": "no-store" };

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...noStore, ...headers },
  });
}

const publicUser = (u) => ({ id: u.id, name: u.name, role: u.role, created_at: u.created_at });

/** Dono da "carga inicial" (as frentes de trabalho do Victor): só a primeira conta criada. */
async function withFirst(ctx, u) {
  const flag = await getJSON(ctx.store, FIRST_ADMIN_KEY);
  return { ...publicUser(u), is_first_admin: !!flag && flag.value.id === u.id };
}

async function readJson(request, max = LIMITS.json) {
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.length > max) throw new ApiError(413, "grande_demais", "O conteúdo enviado é grande demais.");
  try {
    const v = JSON.parse(new TextDecoder().decode(buf));
    if (v === null || typeof v !== "object") throw new Error("x");
    return v;
  } catch {
    throw new ApiError(400, "json_invalido", "Pedido inválido.");
  }
}

async function readBytes(request, max) {
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.length > max) {
    throw new ApiError(413, "grande_demais", `O conteúdo passa do limite de ${(max / 1048576).toFixed(max % 1048576 ? 1 : 0)} MB.`);
  }
  return buf;
}

// ---------------------------------------------------------------- sessões e contas

async function loadUser(ctx, id) {
  const r = await getJSON(ctx.store, `users/${id}`);
  return r ? r.value : null;
}

async function authenticate(request, ctx) {
  const token = readCookie(request, "avant_session");
  if (!token) return null;
  const key = `sessions/${sha256(token)}`;
  const s = await getJSON(ctx.store, key);
  if (!s) return null;
  if (s.value.exp < ctx.now()) {
    await ctx.store.del(key);
    return null;
  }
  const user = await loadUser(ctx, s.value.uid);
  if (!user || user.pwv !== s.value.pwv) return null; // conta excluída ou senha trocada
  return { user, token };
}

async function requireUser(request, ctx) {
  const a = await authenticate(request, ctx);
  if (!a) throw new ApiError(401, "nao_autenticado", "Entre com a sua conta para continuar.");
  return a.user;
}

async function requireAdmin(request, ctx) {
  const u = await requireUser(request, ctx);
  if (u.role !== "admin") throw new ApiError(403, "somente_admin", "Somente o administrador pode fazer isso.");
  return u;
}

async function createSession(ctx, user) {
  const token = newToken();
  await putJSON(ctx.store, `sessions/${sha256(token)}`, {
    uid: user.id, pwv: user.pwv, exp: ctx.now() + SESSION_DAYS * 86400_000,
  });
  return token;
}

const cookieFor = (request, token) =>
  cookieHeader(token, { secure: new URL(request.url).protocol === "https:" });

async function allUsers(ctx) {
  const keys = await ctx.store.list("users/");
  const out = [];
  for (const k of keys) {
    const r = await getJSON(ctx.store, k);
    if (r) out.push(r.value);
  }
  return out;
}

/** A primeira conta criada é a do administrador (com proteção contra corrida e recuperação de órfã). */
async function claimAdmin(ctx, id) {
  const stamp = { id, at: ctx.now() };
  const first = await putJSON(ctx.store, FIRST_ADMIN_KEY, stamp, { ifNew: true });
  if (first.modified) return "admin";
  const flag = await getJSON(ctx.store, FIRST_ADMIN_KEY);
  if (!flag) return "membro";
  const owner = await loadUser(ctx, flag.value.id);
  const old = ctx.now() - flag.value.at > 60_000;
  if (!owner && old) {
    // a primeira conta nunca chegou a existir; só assume se NÃO houver nenhum administrador
    const admins = (await allUsers(ctx)).filter((u) => u.role === "admin");
    if (!admins.length) {
      const r = await putJSON(ctx.store, FIRST_ADMIN_KEY, stamp, { ifMatch: flag.etag });
      if (r.modified) return "admin";
    }
  }
  return "membro";
}

async function handleStatus(ctx) {
  const flag = await ctx.store.getMeta(FIRST_ADMIN_KEY);
  return json(200, { firstAccount: !flag, needCode: !!ctx.env.AVANT_ACCESS_CODE });
}

// ---------------------------------------------------------------- código de recuperação de senha

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sem I, O, 0 e 1 (evita confusão)

function newRecoveryCode() {
  const bytes = randomBytes(12);
  let raw = "";
  for (const b of bytes) raw += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

const normalizeCode = (c) => String(c ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

async function makeRecovery() {
  const code = newRecoveryCode();
  const rec = await hashPassword(normalizeCode(code));
  return { code, rec: { salt: rec.salt, hash: rec.hash, iter: rec.iter } };
}

async function handleRegister(request, ctx) {
  const body = await readJson(request);
  const nErr = nameError(body.name);
  if (nErr) throw new ApiError(400, "nome", nErr);
  const pErr = passwordError(body.password);
  if (pErr) throw new ApiError(400, "senha", pErr);
  const required = ctx.env.AVANT_ACCESS_CODE;
  if (required && String(body.code ?? "") !== required) {
    throw new ApiError(403, "codigo", "O código da equipe está incorreto.");
  }

  const name = normalizeName(body.name);
  const key = nameKey(name);
  const id = newId();
  const pw = await hashPassword(body.password);

  const reserve = await putJSON(ctx.store, `names/${key}`, { id }, { ifNew: true });
  if (!reserve.modified) {
    throw new ApiError(409, "nome_em_uso", 'Já existe uma conta com esse nome. Use "Entrar" ou escolha outro nome.');
  }
  try {
    const role = await claimAdmin(ctx, id);
    const recovery = await makeRecovery();
    const user = {
      id, name, key, role, ...pw, pwv: 1, created_at: new Date(ctx.now()).toISOString(),
      recovery: recovery.rec,
    };
    await putJSON(ctx.store, `users/${id}`, user, { ifNew: true });
    // cartões trazidos do site antigo esperando esta pessoa criar a conta
    const pending = (await getJSON(ctx.store, `import/pending/${key}`))?.value;
    await updateJSON(ctx.store, BOARD_KEY, (board) => {
      board ??= { version: 0, docs: {} };
      board.docs[id] = { name, items: pending?.items ?? [], updated_at: user.created_at };
      board.version++;
      return board;
    });
    if (pending) await ctx.store.del(`import/pending/${key}`).catch(() => {});
    const token = await createSession(ctx, user);
    return json(201, { user: await withFirst(ctx, user), firstAccount: role === "admin", recoveryCode: recovery.code }, {
      "set-cookie": cookieFor(request, token),
    });
  } catch (e) {
    await ctx.store.del(`names/${key}`).catch(() => {});
    throw e;
  }
}

async function handleLogin(request, ctx) {
  const body = await readJson(request);
  const nErr = nameError(body.name);
  if (nErr) throw new ApiError(400, "nome", nErr);
  if (typeof body.password !== "string" || !body.password) throw new ApiError(400, "senha", "Informe sua senha.");

  const key = nameKey(body.name);
  const attemptsKey = `attempts/${sha256(key)}`;
  const now = ctx.now();
  const att = await getJSON(ctx.store, attemptsKey);
  if (att && att.value.until && att.value.until > now) {
    const s = Math.ceil((att.value.until - now) / 1000);
    throw new ApiError(429, "bloqueado", `Muitas tentativas erradas. Tente de novo em ${s} segundo${s === 1 ? "" : "s"}.`, { retry_after: s });
  }

  const idRec = await getJSON(ctx.store, `names/${key}`);
  const user = idRec ? await loadUser(ctx, idRec.value.id) : null;
  let ok = false;
  if (user) ok = await verifyPassword(body.password, user);
  else await hashPassword(body.password); // custo igual, para não revelar se o nome existe

  if (!ok) {
    let locked = 0;
    await updateJSON(ctx.store, attemptsKey, (cur) => {
      const fresh = cur && now - (cur.last ?? 0) < 15 * 60_000 ? cur : { count: 0 };
      const count = (fresh.count ?? 0) + 1;
      const next = { count, last: now };
      if (count >= MAX_ATTEMPTS) {
        next.until = now + LOCK_SECONDS * 1000;
        next.count = 0;
        locked = LOCK_SECONDS;
      }
      return next;
    });
    if (locked) {
      throw new ApiError(429, "bloqueado", `Muitas tentativas erradas. Tente de novo em ${locked} segundos.`, { retry_after: locked });
    }
    throw new ApiError(401, "credenciais", "Nome ou senha incorretos.");
  }
  if (att) await ctx.store.del(attemptsKey).catch(() => {});
  const token = await createSession(ctx, user);
  return json(200, { user: await withFirst(ctx, user) }, { "set-cookie": cookieFor(request, token) });
}

async function handleLogout(request, ctx) {
  const token = readCookie(request, "avant_session");
  if (token) await ctx.store.del(`sessions/${sha256(token)}`).catch(() => {});
  return json(200, { ok: true }, {
    "set-cookie": clearCookieHeader({ secure: new URL(request.url).protocol === "https:" }),
  });
}

/** Sem sessão devolve { user: null } (200), para a tela de entrada não gerar erro de rede. */
async function handleMe(request, ctx) {
  const a = await authenticate(request, ctx);
  return json(200, { user: a ? await withFirst(ctx, a.user) : null });
}

async function handleRename(request, ctx) {
  const user = await requireUser(request, ctx);
  const body = await readJson(request);
  const nErr = nameError(body.name);
  if (nErr) throw new ApiError(400, "nome", nErr);
  const name = normalizeName(body.name);
  const key = nameKey(name);
  const oldKey = user.key ?? nameKey(user.name);
  if (key !== oldKey) {
    const reserve = await putJSON(ctx.store, `names/${key}`, { id: user.id }, { ifNew: true });
    if (!reserve.modified) throw new ApiError(409, "nome_em_uso", "Já existe uma conta com esse nome. Escolha outro.");
  }
  try {
    await updateJSON(ctx.store, `users/${user.id}`, (cur) => {
      if (!cur) throw new ApiError(404, "conta", "Conta não encontrada.");
      return { ...cur, name, key };
    });
  } catch (e) {
    if (key !== oldKey) await ctx.store.del(`names/${key}`).catch(() => {});
    throw e;
  }
  if (key !== oldKey) await ctx.store.del(`names/${oldKey}`).catch(() => {});
  await updateJSON(ctx.store, BOARD_KEY, (board) => {
    if (!board?.docs?.[user.id]) return undefined;
    board.docs[user.id].name = name;
    board.version++;
    return board;
  }).catch(() => {});
  return json(200, { user: await withFirst(ctx, { ...user, name, key }) });
}

async function handleChangePassword(request, ctx) {
  const user = await requireUser(request, ctx);
  const body = await readJson(request);
  if (!(await verifyPassword(String(body.current ?? ""), user))) {
    throw new ApiError(400, "senha_atual", "A senha atual está incorreta.");
  }
  const err = passwordError(body.next);
  if (err) throw new ApiError(400, "senha", err);
  const pw = await hashPassword(body.next);
  let updated;
  await updateJSON(ctx.store, `users/${user.id}`, (cur) => {
    if (!cur) throw new ApiError(404, "conta", "Conta não encontrada.");
    updated = { ...cur, ...pw, pwv: (cur.pwv ?? 1) + 1 };
    return updated;
  });
  const token = await createSession(ctx, updated); // mantém este aparelho conectado; os outros caem
  return json(200, { ok: true }, { "set-cookie": cookieFor(request, token) });
}


// ---------------------------------------------------------------- recuperar senha

/** Controle de tentativas (bloqueio de 1 minuto após 5 erros), compartilhado por entrar e recuperar. */
async function checkLock(ctx, attemptsKey) {
  const now = ctx.now();
  const att = await getJSON(ctx.store, attemptsKey);
  if (att && att.value.until && att.value.until > now) {
    const s = Math.ceil((att.value.until - now) / 1000);
    throw new ApiError(429, "bloqueado", `Muitas tentativas erradas. Tente de novo em ${s} segundo${s === 1 ? "" : "s"}.`, { retry_after: s });
  }
  return att;
}

async function registerFailure(ctx, attemptsKey) {
  const now = ctx.now();
  let locked = 0;
  await updateJSON(ctx.store, attemptsKey, (cur) => {
    const fresh = cur && now - (cur.last ?? 0) < 15 * 60_000 ? cur : { count: 0 };
    const count = (fresh.count ?? 0) + 1;
    const next = { count, last: now };
    if (count >= MAX_ATTEMPTS) {
      next.until = now + LOCK_SECONDS * 1000;
      next.count = 0;
      locked = LOCK_SECONDS;
    }
    return next;
  });
  if (locked) {
    throw new ApiError(429, "bloqueado", `Muitas tentativas erradas. Tente de novo em ${locked} segundos.`, { retry_after: locked });
  }
}

/** Nome + código de recuperação -> define nova senha. O código usado deixa de valer e um novo é entregue. */
async function handleRecover(request, ctx) {
  const body = await readJson(request);
  const nErr = nameError(body.name);
  if (nErr) throw new ApiError(400, "nome", nErr);
  const code = normalizeCode(body.code);
  if (code.length !== 12) throw new ApiError(400, "codigo", "Informe o código de recuperação (12 letras e números).");
  const pErr = passwordError(body.next);
  if (pErr) throw new ApiError(400, "senha", pErr);

  const key = nameKey(body.name);
  const attemptsKey = `attempts/rec-${sha256(key)}`;
  const att = await checkLock(ctx, attemptsKey);

  const idRec = await getJSON(ctx.store, `names/${key}`);
  const user = idRec ? await loadUser(ctx, idRec.value.id) : null;
  let ok = false;
  if (user?.recovery) ok = await verifyPassword(code, user.recovery);
  else await hashPassword(code); // custo igual, para não revelar se a conta existe

  if (!ok) {
    await registerFailure(ctx, attemptsKey);
    throw new ApiError(401, "recuperacao", "Nome ou código de recuperação incorretos. Se você perdeu o código, peça ao administrador para definir uma nova senha.");
  }
  if (att) await ctx.store.del(attemptsKey).catch(() => {});

  const pw = await hashPassword(body.next);
  const fresh = await makeRecovery();
  let updated;
  await updateJSON(ctx.store, `users/${user.id}`, (cur) => {
    if (!cur) throw new ApiError(404, "conta", "Conta não encontrada.");
    updated = { ...cur, ...pw, pwv: (cur.pwv ?? 1) + 1, recovery: fresh.rec };
    return updated;
  });
  const token = await createSession(ctx, updated);
  return json(200, { user: await withFirst(ctx, updated), recoveryCode: fresh.code }, { "set-cookie": cookieFor(request, token) });
}

/** Gera (ou troca) o código de recuperação de quem já tem conta; exige a senha atual. */
async function handleNewRecoveryCode(request, ctx) {
  const user = await requireUser(request, ctx);
  const body = await readJson(request);
  if (!(await verifyPassword(String(body.current ?? ""), user))) {
    throw new ApiError(400, "senha_atual", "A senha atual está incorreta.");
  }
  const fresh = await makeRecovery();
  await updateJSON(ctx.store, `users/${user.id}`, (cur) => {
    if (!cur) throw new ApiError(404, "conta", "Conta não encontrada.");
    return { ...cur, recovery: fresh.rec };
  });
  return json(200, { recoveryCode: fresh.code });
}

// ---------------------------------------------------------------- pessoas (para atribuir tarefas)

/** Lista simples (id e nome) das contas, para escolher a quem atribuir. Qualquer pessoa logada vê. */
async function handleDirectory(request, ctx) {
  await requireUser(request, ctx);
  const users = (await allUsers(ctx)).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  return json(200, users.map((u) => ({ id: u.id, name: u.name })));
}

// ---------------------------------------------------------------- tarefas da equipe

const emptyTasks = () => ({ version: 0, tasks: {} });

function visibleTasks(doc, user) {
  return Object.values(doc.tasks)
    .filter((t) => canSee(t, user))
    .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.created_at.localeCompare(b.created_at));
}

async function handleListTasks(request, ctx) {
  const user = await requireUser(request, ctx);
  const cur = await getJSON(ctx.store, TASKS_KEY);
  const base = cur?.etag ?? "0";
  // a etiqueta inclui o usuário: duas pessoas veem listas diferentes e não podem trocar o "304"
  const tag = `"${sha256(`${base}|${user.id}|${user.role}`).slice(0, 24)}"`;
  if (request.headers.get("if-none-match") === tag) {
    return new Response(null, { status: 304, headers: { etag: tag, ...noStore } });
  }
  const tasks = cur ? visibleTasks(cur.value, user) : [];
  return json(200, { tag, me: user.id, tasks }, { etag: tag });
}

async function resolveAssignee(ctx, id) {
  if (!id) return { assignee: null, assignee_name: null };
  const u = await loadUser(ctx, id);
  if (!u) throw new ApiError(400, "responsavel", "A pessoa escolhida não tem conta no sistema.");
  return { assignee: u.id, assignee_name: u.name };
}

async function handleCreateTask(request, ctx) {
  const user = await requireUser(request, ctx);
  const body = await readJson(request);
  let input;
  try { input = cleanTaskInput(body); } catch (e) { throw new ApiError(e.status ?? 400, e.code ?? "tarefa", e.message); }
  const who = await resolveAssignee(ctx, input.assignee);
  const nowIso = new Date(ctx.now()).toISOString();
  const task = {
    id: newId(),
    title: input.title,
    description: input.description ?? "",
    visibility: input.visibility ?? "individual",
    kind: input.kind ?? "fazer",
    status: input.status ?? "pendente",
    impact: input.impact ?? null,
    due_date: input.due_date ?? null,
    due_time: input.due_time ?? null,
    end_date: null,
    color: input.color ?? null,
    note: input.note ?? "",
    origin: input.origin ?? "tarefa",
    subtasks: input.subtasks ?? [],
    ...who,
    owner: user.id,
    owner_name: user.name,
    created_at: nowIso,
    updated_at: nowIso,
    done_at: null,
    done_by: null,
  };
  try { task.end_date = checkSpan(task.due_date, input.end_date ?? null); } catch (e) { throw new ApiError(400, "periodo", e.message); }
  if (task.status === "concluida") { task.done_at = nowIso; task.done_by = user.name; }
  await updateJSON(ctx.store, TASKS_KEY, (doc) => {
    doc ??= emptyTasks();
    if (Object.keys(doc.tasks).length >= TASK_LIMITS.tasks) {
      throw new ApiError(413, "tarefas_demais", "O limite de tarefas da equipe foi atingido.");
    }
    doc.tasks[task.id] = task;
    doc.version++;
    return doc;
  });
  return json(201, task);
}

async function handleUpdateTask(request, ctx, id) {
  const user = await requireUser(request, ctx);
  const body = await readJson(request);
  let patch;
  try { patch = cleanTaskInput(body, { partial: true }); } catch (e) { throw new ApiError(e.status ?? 400, e.code ?? "tarefa", e.message); }
  const who = patch.assignee !== undefined ? await resolveAssignee(ctx, patch.assignee) : null;
  const nowIso = new Date(ctx.now()).toISOString();
  let result;
  await updateJSON(ctx.store, TASKS_KEY, (doc) => {
    const task = doc?.tasks[id];
    if (!task || !canSee(task, user)) throw new ApiError(404, "tarefa", "Tarefa não encontrada.");
    if (!canManage(task, user)) {
      if (task.assignee !== user.id || !assigneeCanApply(task, patch)) {
        throw new ApiError(403, "sem_permissao", "Você só pode alterar as tarefas que criou. Quem recebe a tarefa pode mudar a situação e marcar as subtarefas.");
      }
    }
    const next = { ...task, ...patch, ...(who ?? {}), updated_at: nowIso };
    if (patch.end_date !== undefined || patch.due_date !== undefined) {
      try { next.end_date = checkSpan(next.due_date, next.end_date ?? null); } catch (e) { throw new ApiError(400, "periodo", e.message); }
    }
    if (patch.status && patch.status !== task.status) {
      next.done_at = patch.status === "concluida" ? nowIso : null;
      next.done_by = patch.status === "concluida" ? user.name : null;
    }
    doc.tasks[id] = next;
    doc.version++;
    result = next;
    return doc;
  });
  return json(200, result);
}

async function handleDeleteTask(request, ctx, id) {
  const user = await requireUser(request, ctx);
  await updateJSON(ctx.store, TASKS_KEY, (doc) => {
    const task = doc?.tasks[id];
    if (!task || !canSee(task, user)) throw new ApiError(404, "tarefa", "Tarefa não encontrada.");
    if (!canManage(task, user)) throw new ApiError(403, "sem_permissao", "Só quem criou a tarefa (ou o administrador) pode excluí-la.");
    delete doc.tasks[id];
    doc.version++;
    return doc;
  });
  return json(200, { ok: true });
}

// ---------------------------------------------------------------- administração

async function handleListUsers(request, ctx) {
  await requireAdmin(request, ctx);
  const users = (await allUsers(ctx)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  return json(200, users.map(publicUser));
}

async function handleUpdateUser(request, ctx, id) {
  await requireAdmin(request, ctx);
  const body = await readJson(request);
  if (body.role !== undefined && body.role !== "admin" && body.role !== "membro") {
    throw new ApiError(400, "perfil", "Perfil inválido.");
  }
  let pw = null;
  if (body.password !== undefined) {
    const err = passwordError(body.password);
    if (err) throw new ApiError(400, "senha", err);
    pw = await hashPassword(body.password);
  }
  const target = await loadUser(ctx, id);
  if (!target) throw new ApiError(404, "conta", "Conta não encontrada.");
  if (body.role === "membro" && target.role === "admin") {
    const admins = (await allUsers(ctx)).filter((u) => u.role === "admin");
    if (admins.length <= 1) throw new ApiError(400, "ultimo_admin", "É preciso ter pelo menos um administrador.");
  }
  await updateJSON(ctx.store, `users/${id}`, (cur) => {
    if (!cur) throw new ApiError(404, "conta", "Conta não encontrada.");
    const next = { ...cur };
    if (body.role) next.role = body.role;
    if (pw) Object.assign(next, pw, { pwv: (cur.pwv ?? 1) + 1 });
    return next;
  });
  return json(200, { ok: true });
}

async function handleDeleteUser(request, ctx, id) {
  const admin = await requireAdmin(request, ctx);
  if (admin.id === id) throw new ApiError(400, "propria_conta", "Você não pode excluir a própria conta.");
  const target = await loadUser(ctx, id);
  if (!target) throw new ApiError(404, "conta", "Conta não encontrada.");
  if (target.role === "admin") {
    const admins = (await allUsers(ctx)).filter((u) => u.role === "admin");
    if (admins.length <= 1) throw new ApiError(400, "ultimo_admin", "É preciso ter pelo menos um administrador.");
  }
  await ctx.store.del(`users/${id}`);
  await ctx.store.del(`names/${target.key ?? nameKey(target.name)}`);
  await ctx.store.del(`data/${id}`).catch(() => {});
  await ctx.store.del(`prefs/${id}`).catch(() => {});
  await ctx.store.del(`presence/${id}`).catch(() => {});
  await ctx.store.del(`avatars/${id}`).catch(() => {});
  for (const k of await ctx.store.list(`docfiles/${id}/`)) await ctx.store.del(k).catch(() => {});
  // tarefas que estavam com ela voltam a ficar sem responsável
  await updateJSON(ctx.store, TASKS_KEY, (doc) => {
    if (!doc) return undefined;
    let changed = false;
    for (const t of Object.values(doc.tasks)) {
      if (t.assignee === id) { t.assignee = null; t.assignee_name = null; changed = true; }
    }
    if (!changed) return undefined;
    doc.version++;
    return doc;
  });
  // os cartões dela continuam no quadro, marcados como de conta removida
  await updateJSON(ctx.store, BOARD_KEY, (board) => {
    if (!board?.docs[id]) return undefined;
    board.docs[id].removed = true;
    board.version++;
    return board;
  });
  return json(200, { ok: true });
}


// ---------------------------------------------------------------- presença, horas do dia e foto de perfil

const GRACE_MS = 150_000; // sem sinal por mais que isso: o cronômetro do dia pausa sozinho
const ONLINE_MS = 90_000; // "online" = deu sinal há menos de 90 s
const TOUCH_MS = 25_000; // grava presença no máximo a cada 25 s por pessoa
const AVATAR_MAX = 80 * 1024;
const dayOf = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date(ms));

function normPresence(doc, now) {
  const d = { seen: 0, date: dayOf(now), ms: 0, since: null, av: 0, ...(doc ?? {}) };
  if (d.date !== dayOf(now)) { d.date = dayOf(now); d.ms = 0; d.since = null; } // virou o dia
  return d;
}
function bank(d, now) {
  if (d.since) {
    const end = Math.min(now, d.seen + GRACE_MS);
    if (end > d.since) d.ms += end - d.since;
    d.since = null;
  }
}
function presenceView(id, name, doc, now) {
  const d = doc && doc.date === dayOf(now) ? doc : { ...(doc ?? {}), ms: 0, since: null };
  const running = !!d.since && now - (d.seen ?? 0) <= GRACE_MS;
  const extra = d.since ? Math.max(0, Math.min(now, (d.seen ?? 0) + GRACE_MS) - d.since) : 0;
  return {
    id, name,
    online: !!d.seen && now - d.seen <= ONLINE_MS,
    working: running,
    worked_ms: Math.round((d.ms ?? 0) + extra),
    av: doc?.av ?? 0,
  };
}

async function touchPresence(ctx, user) {
  const now = ctx.now();
  const cur = await getJSON(ctx.store, `presence/${user.id}`);
  if (cur && now - (cur.value.seen ?? 0) < TOUCH_MS && cur.value.date === dayOf(now)) return;
  const d = normPresence(cur?.value, now);
  const wasRunning = !!d.since && now - d.seen <= GRACE_MS;
  bank(d, now);
  if (wasRunning) d.since = now;
  d.seen = now;
  await putJSON(ctx.store, `presence/${user.id}`, d);
}

async function handlePresenceList(request, ctx) {
  await requireUser(request, ctx);
  const now = ctx.now();
  const users = await allUsers(ctx);
  const rows = await Promise.all(users.map(async (u) => {
    const cur = await getJSON(ctx.store, `presence/${u.id}`);
    return presenceView(u.id, u.name, cur?.value, now);
  }));
  rows.sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name, "pt-BR"));
  return json(200, { now, people: rows });
}

async function handleWorkTimer(request, ctx) {
  const user = await requireUser(request, ctx);
  const body = await readJson(request);
  if (body.action !== "start" && body.action !== "stop") throw new ApiError(400, "acao", "Ação inválida.");
  const now = ctx.now();
  const cur = await getJSON(ctx.store, `presence/${user.id}`);
  const d = normPresence(cur?.value, now);
  bank(d, now);
  d.seen = now;
  if (body.action === "start") d.since = now;
  await putJSON(ctx.store, `presence/${user.id}`, d);
  return json(200, presenceView(user.id, user.name, d, now));
}

function sniffImage(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

async function handlePutAvatar(request, ctx) {
  const user = await requireUser(request, ctx);
  const bytes = await readBytes(request, AVATAR_MAX).catch((e) => {
    if (e.status === 413) throw new ApiError(413, "grande_demais", "A foto passa de 80 KB depois de reduzida. Escolha outra imagem.");
    throw e;
  });
  const mime = sniffImage(bytes);
  if (!mime) throw new ApiError(400, "imagem", "Use uma foto JPG, PNG ou WEBP.");
  await ctx.store.put(`avatars/${user.id}`, bytes, { metadata: { mime } });
  const now = ctx.now();
  const cur = await getJSON(ctx.store, `presence/${user.id}`);
  const d = normPresence(cur?.value, now);
  d.av = now;
  await putJSON(ctx.store, `presence/${user.id}`, d);
  return json(200, { av: d.av });
}

async function handleDeleteAvatar(request, ctx) {
  const user = await requireUser(request, ctx);
  await ctx.store.del(`avatars/${user.id}`).catch(() => {});
  const now = ctx.now();
  const cur = await getJSON(ctx.store, `presence/${user.id}`);
  if (cur) { const d = normPresence(cur.value, now); d.av = 0; await putJSON(ctx.store, `presence/${user.id}`, d); }
  return json(200, { av: 0 });
}

async function handleGetAvatar(request, ctx, id) {
  await requireUser(request, ctx);
  const r = await ctx.store.get(`avatars/${id}`);
  if (!r) throw new ApiError(404, "foto", "Sem foto.");
  return new Response(r.bytes, {
    status: 200,
    headers: { "content-type": r.metadata.mime ?? "image/jpeg", "x-content-type-options": "nosniff", "cache-control": "private, max-age=86400" },
  });
}


// ---------------------------------------------------------------- conversas (estilo Teams) e arquivos

const CHAT_TEXT_MAX = 4000;
const CHAT_KEEP = 800;            // mensagens guardadas por conversa
const CHUNK_MAX = 4 * 1024 * 1024; // cada pedaço de arquivo (limite de 6 MB das funções)
const CHUNKS_MAX = 2048;          // 2048 x 4 MB = 8 GB por arquivo, na prática sem limite
const pairKey = (a, b) => [a, b].sort().join(".");
const ID24 = /^[0-9a-f]{24}$/;

async function chatPeer(ctx, me, peerId) {
  if (!ID24.test(peerId) || peerId === me.id) throw new ApiError(400, "pessoa", "Escolha outra pessoa da equipe.");
  const peer = await loadUser(ctx, peerId);
  if (!peer) throw new ApiError(404, "pessoa", "Essa pessoa não está mais na equipe.");
  return peer;
}

async function handleChatSummary(request, ctx) {
  const me = await requireUser(request, ctx);
  const reads = (await getJSON(ctx.store, `chatread/${me.id}`))?.value ?? {};
  const keys = (await ctx.store.list("chat/")).filter((k) => k.slice(5).split(".").includes(me.id));
  const peers = {};
  for (const k of keys) {
    const r = await getJSON(ctx.store, k);
    if (!r) continue;
    const peerId = k.slice(5).split(".").find((x) => x !== me.id);
    const msgs = r.value.msgs ?? [];
    const last = msgs[msgs.length - 1];
    if (!last) continue;
    const since = reads[peerId] ?? 0;
    peers[peerId] = {
      last: { from: last.from, at: last.at, text: last.text.slice(0, 80), file: last.file ? last.file.name : null },
      unread: msgs.filter((m) => m.from !== me.id && m.at > since).length,
    };
  }
  return json(200, { peers });
}

async function handleChatThread(request, ctx, peerId) {
  const me = await requireUser(request, ctx);
  await chatPeer(ctx, me, peerId);
  const url = new URL(request.url);
  const after = Number(url.searchParams.get("after") ?? 0) || 0;
  const r = await getJSON(ctx.store, `chat/${pairKey(me.id, peerId)}`);
  const all = r?.value.msgs ?? [];
  const msgs = all.filter((m) => m.at > after);
  if (url.searchParams.get("read") === "1" && all.length) {
    const lastAt = all[all.length - 1].at;
    await updateJSON(ctx.store, `chatread/${me.id}`, (cur) => {
      const d = cur ?? {};
      if ((d[peerId] ?? 0) >= lastAt) return undefined;
      d[peerId] = lastAt;
      return d;
    });
  }
  return json(200, { msgs, now: ctx.now() });
}

async function handleChatSend(request, ctx, peerId) {
  const me = await requireUser(request, ctx);
  await chatPeer(ctx, me, peerId);
  const body = await readJson(request);
  const text = String(body.text ?? "").trim().slice(0, CHAT_TEXT_MAX);
  let file = null;
  if (body.file) {
    const fid = String(body.file.id ?? "");
    if (!ID24.test(fid)) throw new ApiError(400, "arquivo", "Arquivo inválido.");
    const meta = (await getJSON(ctx.store, `chatmeta/${fid}`))?.value;
    if (!meta || meta.uid !== me.id || meta.peer !== peerId) throw new ApiError(400, "arquivo", "Arquivo não encontrado.");
    const have = (await ctx.store.list(`chatfile/${fid}/`)).length;
    if (have !== meta.chunks) throw new ApiError(400, "arquivo_incompleto", "O envio do arquivo não terminou. Tente de novo.");
    file = { id: fid, name: meta.name, size: meta.size, type: meta.type };
  }
  if (!text && !file) throw new ApiError(400, "vazio", "Escreva uma mensagem ou anexe um arquivo.");
  const at = ctx.now();
  const msg = { id: newId(), from: me.id, at, text, ...(file ? { file } : {}) };
  await updateJSON(ctx.store, `chat/${pairKey(me.id, peerId)}`, (cur) => {
    const d = cur ?? { msgs: [] };
    const last = d.msgs[d.msgs.length - 1];
    msg.at = Math.max(at, last ? last.at + 1 : 0); // ordem estável
    d.msgs.push(msg);
    if (d.msgs.length > CHAT_KEEP) d.msgs = d.msgs.slice(-CHAT_KEEP);
    return d;
  });
  return json(201, { msg });
}

async function handleChatEdit(request, ctx, peerId, msgId) {
  const me = await requireUser(request, ctx);
  await chatPeer(ctx, me, peerId);
  const body = await readJson(request);
  const text = String(body.text ?? "").trim().slice(0, CHAT_TEXT_MAX);
  let found = null;
  await updateJSON(ctx.store, `chat/${pairKey(me.id, peerId)}`, (cur) => {
    const m = cur?.msgs.find((z) => z.id === msgId);
    if (!m || m.from !== me.id) return undefined;
    if (!text && !m.file) return undefined;
    m.text = text; m.edited = ctx.now(); found = m;
    return cur;
  });
  if (!found) throw new ApiError(404, "mensagem", "Mensagem não encontrada, ou não é sua, ou ficou vazia.");
  return json(200, { msg: found });
}

async function handleChatDelete(request, ctx, peerId, msgId) {
  const me = await requireUser(request, ctx);
  await chatPeer(ctx, me, peerId);
  let gone = null;
  await updateJSON(ctx.store, `chat/${pairKey(me.id, peerId)}`, (cur) => {
    const i = cur ? cur.msgs.findIndex((z) => z.id === msgId && z.from === me.id) : -1;
    if (i < 0) return undefined;
    gone = cur.msgs.splice(i, 1)[0];
    return cur;
  });
  if (!gone) throw new ApiError(404, "mensagem", "Mensagem não encontrada ou não é sua.");
  if (gone.file) {
    for (const k of await ctx.store.list(`chatfile/${gone.file.id}/`)) await ctx.store.del(k).catch(() => {});
    await ctx.store.del(`chatmeta/${gone.file.id}`).catch(() => {});
  }
  return json(200, { ok: true });
}

async function handleChatUploadStart(request, ctx) {
  const me = await requireUser(request, ctx);
  const body = await readJson(request);
  await chatPeer(ctx, me, String(body.peer ?? ""));
  const chunks = Number(body.chunks);
  const size = Number(body.size);
  if (!Number.isInteger(chunks) || chunks < 1 || chunks > CHUNKS_MAX || !(size >= 0)) throw new ApiError(400, "arquivo", "Arquivo inválido.");
  const fid = newId();
  await putJSON(ctx.store, `chatmeta/${fid}`, {
    uid: me.id, peer: body.peer, chunks, size,
    name: safeName(String(body.name ?? "arquivo")),
    type: String(body.type ?? "application/octet-stream").slice(0, 100) || "application/octet-stream",
  });
  return json(201, { id: fid });
}

async function handleChatUploadChunk(request, ctx, fid, n) {
  const me = await requireUser(request, ctx);
  const meta = (await getJSON(ctx.store, `chatmeta/${fid}`))?.value;
  if (!meta || meta.uid !== me.id) throw new ApiError(404, "arquivo", "Arquivo não encontrado.");
  const idx = Number(n);
  if (!Number.isInteger(idx) || idx < 0 || idx >= meta.chunks) throw new ApiError(400, "parte", "Parte inválida.");
  const bytes = await readBytes(request, CHUNK_MAX);
  await ctx.store.put(`chatfile/${fid}/${String(idx).padStart(5, "0")}`, bytes);
  return json(200, { ok: true });
}

async function handleChatFile(request, ctx, fid) {
  const me = await requireUser(request, ctx);
  const meta = (await getJSON(ctx.store, `chatmeta/${fid}`))?.value;
  if (!meta || (meta.uid !== me.id && meta.peer !== me.id)) throw new ApiError(404, "arquivo", "Arquivo não encontrado.");
  const dl = new URL(request.url).searchParams.get("download") === "1";
  const keys = (await ctx.store.list(`chatfile/${fid}/`)).sort();
  let i = 0;
  const stream = new ReadableStream({
    async pull(controller) {
      if (i >= keys.length) { controller.close(); return; }
      const r = await ctx.store.get(keys[i++]);
      controller.enqueue(r ? r.bytes : new Uint8Array(0));
    },
  });
  const inline = /^(image\/(png|jpeg|gif|webp)|application\/pdf|video\/(mp4|webm)|audio\/)/.test(meta.type);
  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": inline ? meta.type : "application/octet-stream",
      "content-length": String(meta.size),
      "content-disposition": contentDisposition(meta.name, inline && !dl),
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, max-age=3600",
    },
  });
}

// ---------------------------------------------------------------- quadro da equipe

function validateCards(list, label) {
  if (!Array.isArray(list)) throw new ApiError(400, "cartoes", `Lista de cartões inválida (${label}).`);
  if (list.length > LIMITS.cards) throw new ApiError(413, "muitos_cartoes", "Há cartões demais.");
  const seen = new Set();
  for (const c of list) {
    if (!c || typeof c !== "object" || Array.isArray(c) || typeof c.id !== "string" || !c.id || c.id.length > 80) {
      throw new ApiError(400, "cartoes", `Cartão inválido (${label}).`);
    }
    if (seen.has(c.id)) throw new ApiError(400, "cartoes", `Cartão repetido (${label}).`);
    seen.add(c.id);
  }
}

async function handleGetTeam(request, ctx) {
  await requireUser(request, ctx);
  const board = await getJSON(ctx.store, BOARD_KEY);
  const tag = board ? board.etag : "0";
  if (request.headers.get("if-none-match") === tag) {
    return new Response(null, { status: 304, headers: { etag: tag, ...noStore } });
  }
  const people = board
    ? Object.entries(board.value.docs).map(([id, d]) => ({
        id, name: d.name, items: d.items ?? [], removed: !!d.removed, updated_at: d.updated_at,
      }))
    : [];
  return json(200, { tag, people }, { etag: tag });
}

/** Administrador tira do quadro/ranking os cartões de uma conta que já foi removida. */
async function handleDeleteTeamPerson(request, ctx, uid) {
  const user = await requireUser(request, ctx);
  if (user.role !== "admin") throw new ApiError(403, "sem_permissao", "Somente o administrador pode remover do histórico.");
  await updateJSON(ctx.store, BOARD_KEY, (board) => {
    const doc = board?.docs[uid];
    if (!doc) throw new ApiError(404, "pessoa", "Essa pessoa não está no quadro.");
    if (!doc.removed) throw new ApiError(400, "conta_ativa", "Só dá para remover do histórico contas que já foram excluídas.");
    delete board.docs[uid];
    board.version++;
    return board;
  });
  return json(200, { ok: true });
}

/** Qualquer pessoa pode ADICIONAR cartões no quadro de alguém (atribuir trabalho); só o dono ou o
 *  administrador alteram ou apagam cartões já existentes. */
async function handleAddTeamCards(request, ctx, uid) {
  const user = await requireUser(request, ctx);
  const body = await readJson(request);
  validateCards(body.cards, "novos");
  if (!body.cards.length || body.cards.length > 50) throw new ApiError(400, "cartoes", "Envie de 1 a 50 cartões.");
  const now = new Date(ctx.now()).toISOString();
  const cards = body.cards.map((c) => ({
    id: String(c.id).slice(0, 80),
    title: String(c.title ?? "").trim().slice(0, 200) || "Sem título",
    status: ["a_fazer", "em_andamento", "concluida"].includes(c.status) ? c.status : "a_fazer",
    due: /^\d{4}-\d{2}-\d{2}$/.test(c.due ?? "") ? c.due : null,
    project: null,
    notes: c.notes ? String(c.notes).slice(0, 2000) : null,
    kind: null,
    priority: ["baixo", "medio", "alto"].includes(c.priority) ? c.priority : null,
    assigned_by: user.id === uid ? null : user.name,
    created_by: user.name, created_by_id: user.id,
    created_at: now, updated_at: now, completed_at: null, attachments: [],
  }));
  await updateJSON(ctx.store, BOARD_KEY, (board) => {
    board ??= { version: 0, docs: {} };
    const doc = board.docs[uid];
    if (!doc || doc.removed) throw new ApiError(404, "pessoa", "Essa pessoa não está no quadro da equipe.");
    const ids = new Set((doc.items ?? []).map((i) => i.id));
    const add = cards.filter((c) => !ids.has(c.id));
    if ((doc.items ?? []).length + add.length > LIMITS.cards) throw new ApiError(413, "muitos_cartoes", "Há cartões demais.");
    doc.items = [...(doc.items ?? []), ...add];
    doc.updated_at = now;
    board.version++;
    return board;
  });
  return json(201, { ok: true, added: cards.length });
}

/** Qualquer pessoa da equipe pode ATENDER a solicitação de outra: assumir (em andamento),
 *  concluir ou devolver para "A fazer". Quem já assumiu tem a vez; dono e admin sempre podem. */
async function handleAttendCard(request, ctx, uid, cid) {
  const user = await requireUser(request, ctx);
  const body = await readJson(request);
  const status = body.status;
  if (!["a_fazer", "em_andamento", "concluida"].includes(status)) throw new ApiError(400, "status", "Situação inválida.");
  const now = new Date(ctx.now()).toISOString();
  let card;
  await updateJSON(ctx.store, BOARD_KEY, (board) => {
    const doc = board?.docs[uid];
    if (!doc || doc.removed) throw new ApiError(404, "pessoa", "Essa pessoa não está no quadro da equipe.");
    const i = (doc.items ?? []).findIndex((c) => c.id === cid);
    if (i < 0) throw new ApiError(404, "cartao", "Cartão não encontrado.");
    const c = { ...doc.items[i] };
    const boss = user.id === uid || user.role === "admin";
    if (c.taken_by && c.taken_by.id !== user.id && !boss) {
      throw new ApiError(409, "ja_atendida", `${c.taken_by.name} já está atendendo esta solicitação.`);
    }
    if (status === "a_fazer") {
      c.taken_by = null; c.done_by = null; c.completed_at = null;
    } else {
      if (!c.taken_by || (status === "em_andamento" && !boss)) c.taken_by = { id: user.id, name: user.name, at: now };
      if (status === "concluida") {
        c.done_by = user.name;
        c.completed_at = c.status === "concluida" ? c.completed_at : now;
      } else { c.done_by = null; c.completed_at = null; }
    }
    c.status = status;
    c.updated_at = now;
    doc.items = doc.items.map((x, j) => (j === i ? c : x));
    doc.updated_at = now;
    board.version++;
    card = c;
    return board;
  });
  return json(200, { ok: true, card });
}

/** Administrador traz as atividades da equipe do site antigo. Cada pessoa é encontrada pelo nome;
 *  quem ainda não tem conta aqui recebe os cartões quando criar a conta com o mesmo nome. */
async function handleImportTeam(request, ctx) {
  const user = await requireUser(request, ctx);
  if (user.role !== "admin") throw new ApiError(403, "sem_permissao", "Somente o administrador pode importar.");
  const body = await readJson(request);
  if (!Array.isArray(body.people) || body.people.length > 200) throw new ApiError(400, "pessoas", "Lista de pessoas inválida.");
  return json(200, await importTeamPeople(ctx, body.people));
}

async function importTeamPeople(ctx, people) {
  const clean = (list) => {
    validateCards(list, "importados");
    return list.map((c) => ({ ...c, id: String(c.id).slice(0, 80), title: String(c.title ?? "").slice(0, 200) || "Sem título" }));
  };
  const out = { merged: [], pending: [], cards: 0, skipped: 0 };
  const byUid = new Map();
  for (const p of people) {
    const name = normalizeName(String(p?.name ?? "").replace(/ \(conta removida\)$/, ""));
    if (!name) continue;
    const items = clean(Array.isArray(p.items) ? p.items : []);
    if (!items.length) continue;
    const key = nameKey(name);
    const idRec = await getJSON(ctx.store, `names/${key}`);
    if (idRec?.value?.id) {
      const prev = byUid.get(idRec.value.id) ?? { name, items: [] };
      prev.items.push(...items);
      byUid.set(idRec.value.id, prev);
    } else {
      await updateJSON(ctx.store, `import/pending/${key}`, (cur) => {
        cur ??= { name, items: [] };
        const ids = new Set(cur.items.map((i) => i.id));
        const add = items.filter((i) => !ids.has(i.id));
        out.cards += add.length; out.skipped += items.length - add.length;
        cur.items = [...cur.items, ...add].slice(0, LIMITS.cards);
        return cur;
      });
      out.pending.push(name);
    }
  }
  if (byUid.size) {
    await updateJSON(ctx.store, BOARD_KEY, (board) => {
      board ??= { version: 0, docs: {} };
      for (const [uid, p] of byUid) {
        const doc = board.docs[uid];
        if (!doc) continue;
        const ids = new Set((doc.items ?? []).map((i) => i.id));
        const add = p.items.filter((i) => !ids.has(i.id));
        out.cards += add.length; out.skipped += p.items.length - add.length;
        doc.items = [...(doc.items ?? []), ...add].slice(0, LIMITS.cards);
        doc.updated_at = new Date(ctx.now()).toISOString();
        out.merged.push(p.name);
      }
      board.version++;
      return board;
    });
  }
  return out;
}

/** "Importar do sistema antigo" (igual a importar favoritos de outro navegador): a pessoa informa o login
 *  do sistema antigo; o servidor entra lá em nome dela, lê o que ela tem acesso e traz para cá.
 *  A senha não é guardada. */
const OLD_SITE = "https://avant-central-trabalho.netlify.app";
async function handleImportOld(request, ctx) {
  const user = await requireUser(request, ctx);
  const body = await readJson(request);
  const want = { team: body.team !== false, shared: body.shared !== false, mine: body.mine !== false };
  const base = String(ctx.env.AVANT_OLD_URL || OLD_SITE).replace(/\/$/, "");
  const doFetch = ctx.fetch ?? fetch;
  if (typeof body.name !== "string" || !body.name.trim() || typeof body.password !== "string" || !body.password) {
    throw new ApiError(400, "login", "Informe o nome e a senha que você usava no sistema antigo.");
  }
  let login;
  try {
    login = await doFetch(`${base}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json", "x-avant": "1" }, body: JSON.stringify({ name: body.name, password: body.password }) });
  } catch {
    throw new ApiError(502, "antigo_fora", "Não foi possível falar com o sistema antigo agora. Tente de novo em instantes.");
  }
  if (!login.ok) {
    const j = await login.json().catch(() => ({}));
    throw new ApiError(400, "login_antigo", j.message ? `Sistema antigo: ${j.message}` : "Nome ou senha do sistema antigo não conferem.");
  }
  const raw = (login.headers.getSetCookie?.() ?? [login.headers.get("set-cookie") ?? ""]).filter(Boolean);
  const cookie = raw.map((c) => c.split(";")[0]).join("; ");
  const get = (path) => doFetch(`${base}/api${path}`, { headers: { cookie, "x-avant": "1" } });
  const oldMe = (await login.json().catch(() => ({})))?.user ?? {};
  const out = { team: null, shared: null, mine: null };
  try {
    if (want.team) {
      const r = await get("/team");
      if (r.ok) {
        const j = await r.json();
        const mineKey = nameKey(normalizeName(user.name));
        const oldKey = nameKey(normalizeName(String(oldMe.name ?? body.name)));
        // administrador traz o quadro de todos; os demais, só os próprios cartões
        const people = (j.people ?? []).filter((p) => user.role === "admin" || nameKey(normalizeName(String(p.name ?? "").replace(/ \(conta removida\)$/, ""))) === oldKey)
          .map((p) => (user.role !== "admin" ? { ...p, name: user.name } : p));
        out.team = await importTeamPeople(ctx, people);
        void mineKey;
      }
    }
    if (want.shared) {
      const r = await get("/shared-tasks");
      if (r.ok) {
        const j = await r.json();
        const idByName = new Map();
        const resolve = async (name) => {
          if (!name) return null;
          const k = nameKey(normalizeName(String(name)));
          if (!idByName.has(k)) idByName.set(k, (await getJSON(ctx.store, `names/${k}`))?.value?.id ?? null);
          return idByName.get(k);
        };
        const incoming = [];
        for (const t of j.tasks ?? []) {
          if (!t || typeof t.id !== "string" || !t.title) continue;
          const owner = (await resolve(t.owner_name)) ?? user.id;
          const assignee = await resolve(t.assignee_name);
          incoming.push({ ...t, owner, owner_name: owner === user.id && !(await resolve(t.owner_name)) ? user.name : t.owner_name, assignee, assignee_name: assignee ? t.assignee_name : null });
        }
        let added = 0;
        await updateJSON(ctx.store, TASKS_KEY, (doc) => {
          doc ??= emptyTasks();
          added = 0;
          for (const t of incoming) {
            if (doc.tasks[t.id]) continue;
            if (Object.keys(doc.tasks).length >= TASK_LIMITS.tasks) break;
            doc.tasks[t.id] = t; added++;
          }
          doc.version++;
          return doc;
        });
        out.shared = { added, total: incoming.length };
      }
    }
    if (want.mine) {
      const r = await get("/data");
      if (r.status === 204) out.mine = { status: "vazio" };
      else if (r.ok) {
        const bytes = new Uint8Array(await r.arrayBuffer());
        const gz = r.headers.get("x-gz") === "1";
        const key = dataKey(user.id);
        const meta = await ctx.store.getMeta(key);
        if (meta && !body.replaceMine) out.mine = { status: "ja_tem_dados" };
        else {
          const gen = `${ctx.now().toString(36)}-${newId().slice(0, 6)}`;
          await ctx.store.put(key, bytes, { metadata: { gen, savedAt: new Date(ctx.now()).toISOString(), gz }, ...(meta ? { ifMatch: meta.etag } : { ifNew: true }) });
          out.mine = { status: "importado", bytes: bytes.length };
        }
      }
    }
  } finally {
    await doFetch(`${base}/api/auth/logout`, { method: "POST", headers: { cookie, "x-avant": "1" } }).catch(() => {});
  }
  return json(200, out);
}

async function handlePutTeam(request, ctx, uid) {
  const user = await requireUser(request, ctx);
  if (user.id !== uid && user.role !== "admin") {
    throw new ApiError(403, "sem_permissao", "Você só pode alterar os seus próprios cartões.");
  }
  const body = await readJson(request);
  validateCards(body.items, "novos");
  const hasBase = body.base !== undefined;
  if (hasBase) validateCards(body.base, "base");

  let merged;
  const res = await updateJSON(ctx.store, BOARD_KEY, (board) => {
    board ??= { version: 0, docs: {} };
    const doc = board.docs[uid];
    if (!doc) throw new ApiError(404, "pessoa", "Essa pessoa não está no quadro.");
    if (doc.removed && user.role !== "admin") throw new ApiError(403, "sem_permissao", "Conta removida.");
    const before = new Map((doc.items ?? []).map((c) => [c.id, c]));
    merged = hasBase ? mergeCards(doc.items ?? [], body.base, body.items) : body.items;
    merged = merged.map((c) => {
      const old = before.get(c.id);
      if (!old) return c.created_by ? c : { ...c, created_by: user.name, created_by_id: user.id };
      // campos de autoria e atendimento não são forjados pelo cliente
      const keep = {};
      for (const k of ["created_by", "created_by_id", "taken_by", "done_by"]) if (old[k] !== undefined) keep[k] = old[k];
      return { ...c, ...keep };
    });
    if (merged.length > LIMITS.cards) throw new ApiError(413, "muitos_cartoes", "Há cartões demais.");
    doc.items = merged;
    doc.updated_at = new Date(ctx.now()).toISOString();
    board.version++;
    if (JSON.stringify(board).length > 5 * 1024 * 1024) {
      throw new ApiError(413, "quadro_cheio", "O quadro da equipe atingiu o limite de tamanho.");
    }
    return board;
  });
  return json(200, { items: merged, tag: res.etag });
}

// ---------------------------------------------------------------- dados pessoais (banco do usuário)

const dataKey = (uid) => `data/${uid}`;

async function handleGetData(request, ctx) {
  const user = await requireUser(request, ctx);
  const r = await ctx.store.get(dataKey(user.id));
  if (!r) return new Response(null, { status: 204, headers: noStore }); // conta nova: ainda sem dados
  return new Response(r.bytes, {
    status: 200,
    headers: {
      "content-type": "application/octet-stream",
      "x-gen": String(r.metadata.gen ?? ""),
      "x-saved-at": String(r.metadata.savedAt ?? ""),
      "x-gz": r.metadata.gz ? "1" : "0",
      ...noStore,
    },
  });
}

async function handlePutData(request, ctx) {
  const user = await requireUser(request, ctx);
  const bytes = await readBytes(request, LIMITS.data);
  if (!bytes.length) throw new ApiError(400, "vazio", "Conteúdo vazio.");
  const baseGen = request.headers.get("x-base-gen") || null;
  const force = request.headers.get("x-force") === "1";
  const gz = request.headers.get("x-gz") === "1";
  const key = dataKey(user.id);
  for (let attempt = 0; attempt < 6; attempt++) {
    const meta = await ctx.store.getMeta(key);
    const curGen = meta?.metadata?.gen ?? null;
    if (!force && curGen !== baseGen) {
      throw new ApiError(409, "versao", "Outro aparelho salvou alterações antes.", {
        gen: curGen, saved_at: meta?.metadata?.savedAt ?? null,
      });
    }
    const gen = `${ctx.now().toString(36)}-${newId().slice(0, 6)}`;
    const savedAt = new Date(ctx.now()).toISOString();
    const res = await ctx.store.put(key, bytes, {
      metadata: { gen, savedAt, gz },
      ...(meta ? { ifMatch: meta.etag } : { ifNew: true }),
    });
    if (res.modified) return json(200, { gen, savedAt });
    if (!force) {
      const again = await ctx.store.getMeta(key);
      throw new ApiError(409, "versao", "Outro aparelho salvou alterações antes.", {
        gen: again?.metadata?.gen ?? null, saved_at: again?.metadata?.savedAt ?? null,
      });
    }
  }
  throw new ApiError(503, "ocupado", "O sistema está ocupado. Tente novamente.");
}

async function handlePing(request, ctx) {
  const user = await requireUser(request, ctx);
  await touchPresence(ctx, user).catch(() => {});
  const [board, data, tasks] = await Promise.all([
    ctx.store.getMeta(BOARD_KEY),
    ctx.store.getMeta(dataKey(user.id)),
    ctx.store.getMeta(TASKS_KEY),
  ]);
  return json(200, {
    t: board?.etag ?? "0",
    k: tasks?.etag ?? "0",
    d: data?.metadata?.gen ?? null,
    role: user.role,
    now: new Date(ctx.now()).toISOString(),
  });
}

// ---------------------------------------------------------------- preferências (Personalizar), por conta

async function handleGetPrefs(request, ctx) {
  const user = await requireUser(request, ctx);
  const r = await getJSON(ctx.store, `prefs/${user.id}`);
  return json(200, { prefs: r ? r.value : null });
}

async function handlePutPrefs(request, ctx) {
  const user = await requireUser(request, ctx);
  const body = await readJson(request, 16 * 1024);
  if (Array.isArray(body)) throw new ApiError(400, "prefs", "Preferências inválidas.");
  await putJSON(ctx.store, `prefs/${user.id}`, body);
  return json(200, { ok: true });
}

// ---------------------------------------------------------------- arquivos

const extOf = (name) => (String(name).split(".").pop() ?? "").toLowerCase();

function safeName(name) {
  return String(name ?? "arquivo").replace(/[\u0000-\u001f\u007f/\\]/g, "_").slice(0, 160) || "arquivo";
}

function contentDisposition(name, inline) {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

async function handleUploadFile(request, ctx) {
  const user = await requireUser(request, ctx);
  const url = new URL(request.url);
  const name = safeName(url.searchParams.get("name"));
  const ext = extOf(name);
  if (["doc", "docx", "xls", "xlsx", "ppt", "pptx"].includes(ext)) {
    throw new ApiError(415, "office", `"${name}": arquivos do Office não são aceitos como anexo. Salve como PDF e envie novamente.`);
  }
  const type = FILE_TYPES[ext];
  if (!type) {
    throw new ApiError(415, "formato", `"${name}": formato não aceito. Use foto (PNG, JPG, GIF, WEBP), vídeo (MP4, WEBM), PDF ou texto (TXT, CSV, MD, JSON).`);
  }
  const bytes = await readBytes(request, LIMITS.file).catch((e) => {
    if (e.status === 413) throw new ApiError(413, "grande_demais", `"${name}" passa de 4 MB.`);
    throw e;
  });
  if (!bytes.length) throw new ApiError(400, "vazio", `"${name}" está vazio.`);
  const id = newId() + newId().slice(0, 8);
  const uploadedAt = new Date(ctx.now()).toISOString();
  await ctx.store.put(`files/${id}`, bytes, { metadata: { name, type, size: bytes.length, uid: user.id } });
  return json(201, { id, name, type, size: bytes.length, uploaded_at: uploadedAt });
}

async function handleGetFile(request, ctx, id) {
  await requireUser(request, ctx);
  if (!/^[0-9a-f]{20,40}$/.test(id)) throw new ApiError(404, "arquivo", "Arquivo não encontrado.");
  const r = await ctx.store.get(`files/${id}`);
  if (!r) throw new ApiError(404, "arquivo", "Arquivo não encontrado.");
  const dl = new URL(request.url).searchParams.get("download") === "1";
  return new Response(r.bytes, {
    status: 200,
    headers: {
      "content-type": r.metadata.type ?? "application/octet-stream",
      "content-disposition": contentDisposition(r.metadata.name ?? "arquivo", !dl),
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, max-age=3600",
    },
  });
}

async function handlePutDocFile(request, ctx, sha) {
  const user = await requireUser(request, ctx);
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new ApiError(400, "hash", "Identificador inválido.");
  const bytes = await readBytes(request, LIMITS.file).catch((e) => {
    if (e.status === 413) throw new ApiError(413, "grande_demais", "O arquivo passa de 4 MB.");
    throw e;
  });
  if (sha256(bytes) !== sha) throw new ApiError(400, "hash", "O arquivo não confere com o identificador.");
  const filename = safeName(decodeURIComponent(request.headers.get("x-filename") ?? "arquivo"));
  const mime = (request.headers.get("x-mime") ?? "application/octet-stream").slice(0, 100);
  await ctx.store.put(`docfiles/${user.id}/${sha}`, bytes, { metadata: { filename, mime } });
  return json(200, { ok: true });
}

async function handleGetDocFile(request, ctx, sha) {
  const user = await requireUser(request, ctx);
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new ApiError(400, "hash", "Identificador inválido.");
  if (new URL(request.url).searchParams.get("head") === "1") {
    const m = await ctx.store.getMeta(`docfiles/${user.id}/${sha}`);
    if (!m) throw new ApiError(404, "arquivo", "Arquivo não encontrado.");
    return json(200, { ok: true });
  }
  const r = await ctx.store.get(`docfiles/${user.id}/${sha}`);
  if (!r) throw new ApiError(404, "arquivo", "Arquivo não encontrado.");
  return new Response(r.bytes, {
    status: 200,
    headers: {
      "content-type": "application/octet-stream",
      "x-filename": encodeURIComponent(r.metadata.filename ?? "arquivo"),
      "x-mime": r.metadata.mime ?? "application/octet-stream",
      "x-content-type-options": "nosniff",
      ...noStore,
    },
  });
}

// ---------------------------------------------------------------- roteador

export async function handle(request, ctx) {
  ctx.now ??= () => Date.now();
  ctx.env ??= {};
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api/, "").replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();

    if (method !== "GET" && method !== "HEAD" && request.headers.get("x-avant") !== "1") {
      throw new ApiError(403, "csrf", "Pedido não autorizado.");
    }

    let m;
    if (method === "GET" && path === "/health") return json(200, { ok: true, store: ctx.store.kind });
    if (method === "GET" && path === "/auth/status") return await handleStatus(ctx);
    if (method === "POST" && path === "/auth/register") return await handleRegister(request, ctx);
    if (method === "POST" && path === "/auth/login") return await handleLogin(request, ctx);
    if (method === "POST" && path === "/auth/logout") return await handleLogout(request, ctx);
    if (method === "GET" && path === "/auth/me") return await handleMe(request, ctx);
    if (method === "POST" && path === "/auth/name") return await handleRename(request, ctx);
    if (method === "POST" && path === "/auth/password") return await handleChangePassword(request, ctx);
    if (method === "POST" && path === "/auth/recover") return await handleRecover(request, ctx);
    if (method === "POST" && path === "/auth/recovery-code") return await handleNewRecoveryCode(request, ctx);
    if (method === "GET" && path === "/directory") return await handleDirectory(request, ctx);

    if (method === "GET" && path === "/shared-tasks") return await handleListTasks(request, ctx);
    if (method === "POST" && path === "/shared-tasks") return await handleCreateTask(request, ctx);
    if ((m = path.match(/^\/shared-tasks\/([0-9a-f]{24})$/))) {
      if (method === "PATCH") return await handleUpdateTask(request, ctx, m[1]);
      if (method === "DELETE") return await handleDeleteTask(request, ctx, m[1]);
    }

    if (method === "GET" && path === "/users") return await handleListUsers(request, ctx);
    if ((m = path.match(/^\/users\/([0-9a-f]{24})$/))) {
      if (method === "PATCH") return await handleUpdateUser(request, ctx, m[1]);
      if (method === "DELETE") return await handleDeleteUser(request, ctx, m[1]);
    }

    if (method === "GET" && path === "/team") return await handleGetTeam(request, ctx);
    if (method === "POST" && path === "/admin/import-team") return await handleImportTeam(request, ctx);
    if (method === "POST" && path === "/import/old") return await handleImportOld(request, ctx);
    if (method === "POST" && (m = path.match(/^\/team\/([0-9a-f]{24})\/cards$/))) return await handleAddTeamCards(request, ctx, m[1]);
    if (method === "POST" && (m = path.match(/^\/team\/([0-9a-f]{24})\/cards\/([^/]{1,80})\/atender$/))) return await handleAttendCard(request, ctx, m[1], decodeURIComponent(m[2]));
    if (method === "PUT" && (m = path.match(/^\/team\/([0-9a-f]{24})$/))) return await handlePutTeam(request, ctx, m[1]);
    if (method === "DELETE" && (m = path.match(/^\/team\/([0-9a-f]{24})$/))) return await handleDeleteTeamPerson(request, ctx, m[1]);

    if (method === "GET" && path === "/data") return await handleGetData(request, ctx);
    if (method === "PUT" && path === "/data") return await handlePutData(request, ctx);
    if (method === "GET" && path === "/ping") return await handlePing(request, ctx);
    if (method === "GET" && path === "/presence") return await handlePresenceList(request, ctx);
    if (method === "POST" && path === "/presence/work") return await handleWorkTimer(request, ctx);
    if (method === "PUT" && path === "/avatar") return await handlePutAvatar(request, ctx);
    if (method === "DELETE" && path === "/avatar") return await handleDeleteAvatar(request, ctx);
    if (method === "GET" && (m = path.match(/^\/avatar\/([0-9a-f]{24})$/))) return await handleGetAvatar(request, ctx, m[1]);
    if (method === "PATCH" && (m = path.match(/^\/chat\/([0-9a-f]{24})\/([0-9a-f]{24})$/))) return await handleChatEdit(request, ctx, m[1], m[2]);
    if (method === "DELETE" && (m = path.match(/^\/chat\/([0-9a-f]{24})\/([0-9a-f]{24})$/))) return await handleChatDelete(request, ctx, m[1], m[2]);
    if (method === "GET" && path === "/chat") return await handleChatSummary(request, ctx);
    if (method === "POST" && path === "/chat/upload") return await handleChatUploadStart(request, ctx);
    if (method === "PUT" && (m = path.match(/^\/chat\/upload\/([0-9a-f]{24})\/(\d{1,5})$/))) return await handleChatUploadChunk(request, ctx, m[1], m[2]);
    if (method === "GET" && (m = path.match(/^\/chat\/file\/([0-9a-f]{24})$/))) return await handleChatFile(request, ctx, m[1]);
    if (method === "GET" && (m = path.match(/^\/chat\/([0-9a-f]{24})$/))) return await handleChatThread(request, ctx, m[1]);
    if (method === "POST" && (m = path.match(/^\/chat\/([0-9a-f]{24})$/))) return await handleChatSend(request, ctx, m[1]);
    if (method === "GET" && path === "/prefs") return await handleGetPrefs(request, ctx);
    if (method === "PUT" && path === "/prefs") return await handlePutPrefs(request, ctx);

    if (method === "POST" && path === "/files") return await handleUploadFile(request, ctx);
    if (method === "GET" && (m = path.match(/^\/files\/([^/]+)$/))) return await handleGetFile(request, ctx, m[1]);
    if (method === "PUT" && (m = path.match(/^\/docfiles\/([^/]+)$/))) return await handlePutDocFile(request, ctx, m[1]);
    if (method === "GET" && (m = path.match(/^\/docfiles\/([^/]+)$/))) return await handleGetDocFile(request, ctx, m[1]);

    throw new ApiError(404, "rota", "Rota não encontrada.");
  } catch (e) {
    if (e instanceof ApiError) {
      return json(e.status, { code: e.code, message: e.message, ...(e.extra ?? {}) });
    }
    console.error("avant: erro inesperado", e);
    return json(500, { code: "erro", message: "Algo deu errado no servidor. Tente novamente." });
  }
}
