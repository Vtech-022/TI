import { test, after } from "node:test";
import assert from "node:assert/strict";
import { makeCtx, makeClient, body, register, stopBlobs } from "./helpers.mjs";

after(() => stopBlobs());

async function team() {
  const ctx = makeCtx();
  const admin = await register(ctx, "Victor Andrade");
  const ana = await register(ctx, "Ana Souza");
  const beto = await register(ctx, "Beto Lima");
  return { ctx, admin, ana, beto };
}

test("diretório de pessoas: qualquer conta logada vê id e nome, e só isso", async () => {
  const { ana } = await team();
  const res = await ana.c.get("/directory");
  assert.equal(res.status, 200);
  const list = await body(res);
  assert.deepEqual(list.map((u) => u.name), ["Ana Souza", "Beto Lima", "Victor Andrade"]);
  assert.deepEqual(Object.keys(list[0]).sort(), ["id", "name"]);
  const anon = makeClient(makeCtx());
  assert.equal((await anon.get("/directory")).status, 401);
});

test("tarefa atribuída aparece para o responsável e não para quem não tem nada com ela", async () => {
  const { ana, beto } = await team();
  const created = await ana.c.post("/shared-tasks", {
    title: "Validar planilha das unidades", assignee: beto.data.user.id, visibility: "individual", kind: "validar", due_date: "2026-11-05",
  });
  assert.equal(created.status, 201);
  const t = await body(created);
  assert.equal(t.assignee_name, "Beto Lima");
  assert.equal(t.owner_name, "Ana Souza");
  assert.equal(t.kind, "validar");

  const seenByBeto = (await body(await beto.c.get("/shared-tasks"))).tasks;
  assert.equal(seenByBeto.length, 1);
  assert.equal(seenByBeto[0].title, "Validar planilha das unidades");
});

test("visibilidade: individual só para dono e responsável; equipe para todos; admin vê tudo", async () => {
  const { ctx, ana, beto, admin } = await team();
  const caio = await register(ctx, "Caio Reis");
  await ana.c.post("/shared-tasks", { title: "Só minha e do Beto", assignee: beto.data.user.id, visibility: "individual" });
  await ana.c.post("/shared-tasks", { title: "Para toda a equipe", visibility: "equipe" });
  const titles = async (c) => (await body(await c.get("/shared-tasks"))).tasks.map((t) => t.title).sort();
  assert.deepEqual(await titles(ana.c), ["Para toda a equipe", "Só minha e do Beto"]);
  assert.deepEqual(await titles(beto.c), ["Para toda a equipe", "Só minha e do Beto"]);
  assert.deepEqual(await titles(caio.c), ["Para toda a equipe"]);
  assert.deepEqual(await titles(admin.c), ["Para toda a equipe", "Só minha e do Beto"]);
});

test("permissões direto na API: responsável muda só a situação/subtarefas; estranho não edita nem exclui", async () => {
  const { ctx, ana, beto } = await team();
  const caio = await register(ctx, "Caio Reis");
  const t = await body(await ana.c.post("/shared-tasks", {
    title: "Relatório", assignee: beto.data.user.id, visibility: "equipe",
    subtasks: [{ id: "a", title: "Coletar dados" }, { id: "b", title: "Revisar" }],
  }));
  // responsável conclui
  let r = await beto.c.patch(`/shared-tasks/${t.id}`, { status: "concluida" });
  assert.equal(r.status, 200);
  const done = await body(r);
  assert.equal(done.status, "concluida");
  assert.equal(done.done_by, "Beto Lima");
  // responsável marca subtarefa
  r = await beto.c.patch(`/shared-tasks/${t.id}`, { subtasks: [{ id: "a", title: "Coletar dados", done: true }, { id: "b", title: "Revisar" }] });
  assert.equal(r.status, 200);
  // mas não muda título, prazo nem a lista de subtarefas
  assert.equal((await beto.c.patch(`/shared-tasks/${t.id}`, { title: "Outro" })).status, 403);
  assert.equal((await beto.c.patch(`/shared-tasks/${t.id}`, { assignee: null })).status, 403);
  assert.equal((await beto.c.patch(`/shared-tasks/${t.id}`, { subtasks: [{ id: "x", title: "Nova" }] })).status, 403);
  assert.equal((await beto.c.del(`/shared-tasks/${t.id}`)).status, 403);
  // pessoa de fora, mesmo vendo (equipe), não altera
  assert.equal((await caio.c.patch(`/shared-tasks/${t.id}`, { status: "pendente" })).status, 403);
  assert.equal((await caio.c.del(`/shared-tasks/${t.id}`)).status, 403);
  // dono edita e exclui
  assert.equal((await ana.c.patch(`/shared-tasks/${t.id}`, { title: "Relatório mensal" })).status, 200);
  assert.equal((await ana.c.del(`/shared-tasks/${t.id}`)).status, 200);
  assert.equal((await body(await ana.c.get("/shared-tasks"))).tasks.length, 0);
});

test("tarefa individual de outra pessoa é invisível (404) até para tentar mexer", async () => {
  const { ctx, ana } = await team();
  const caio = await register(ctx, "Caio Reis");
  const t = await body(await ana.c.post("/shared-tasks", { title: "Privada", visibility: "individual" }));
  assert.equal((await caio.c.patch(`/shared-tasks/${t.id}`, { status: "concluida" })).status, 404);
  assert.equal((await caio.c.del(`/shared-tasks/${t.id}`)).status, 404);
});

test("validações: título, data, responsável inexistente, subtarefas demais", async () => {
  const { ana } = await team();
  assert.equal((await ana.c.post("/shared-tasks", { title: "a" })).status, 400);
  assert.equal((await ana.c.post("/shared-tasks", { title: "Ok ok", due_date: "31/12/2026" })).status, 400);
  assert.equal((await ana.c.post("/shared-tasks", { title: "Ok ok", assignee: "0".repeat(24) })).status, 400);
  assert.equal((await ana.c.post("/shared-tasks", { title: "Ok ok", impact: "enorme" })).status, 400);
  const many = Array.from({ length: 41 }, (_, i) => ({ title: `s${i}` }));
  assert.equal((await ana.c.post("/shared-tasks", { title: "Ok ok", subtasks: many })).status, 400);
  const semSessao = makeClient((await team()).ctx);
  assert.equal((await semSessao.post("/shared-tasks", { title: "Ok ok" })).status, 401);
});

test("ETag da lista: 304 quando nada mudou e lista nova quando muda; ping avisa", async () => {
  const { ana, beto } = await team();
  const first = await ana.c.get("/shared-tasks");
  const tag = first.headers.get("etag");
  assert.equal((await ana.c.get("/shared-tasks", { "if-none-match": tag })).status, 304);
  const p1 = await body(await ana.c.get("/ping"));
  await beto.c.post("/shared-tasks", { title: "Nova da equipe", visibility: "equipe" });
  const p2 = await body(await ana.c.get("/ping"));
  assert.notEqual(p1.k, p2.k);
  const again = await ana.c.get("/shared-tasks", { "if-none-match": tag });
  assert.equal(again.status, 200);
  assert.equal((await body(again)).tasks.length, 1);
});

test("30 pessoas criando tarefas da equipe ao mesmo tempo: nenhuma se perde", async () => {
  const ctx = makeCtx();
  const people = [];
  for (let i = 0; i < 30; i++) people.push(await register(ctx, `Pessoa ${i + 1}`));
  const res = await Promise.all(people.map((p, i) => p.c.post("/shared-tasks", { title: `Tarefa ${i}`, visibility: "equipe" })));
  assert.ok(res.every((r) => r.status === 201), res.map((r) => r.status).join());
  const list = (await body(await people[0].c.get("/shared-tasks"))).tasks;
  assert.equal(list.length, 30);
});

test("excluir a conta do responsável deixa a tarefa sem responsável (e não some)", async () => {
  const { ana, beto, admin } = await team();
  const t = await body(await ana.c.post("/shared-tasks", { title: "Com o Beto", assignee: beto.data.user.id, visibility: "equipe" }));
  assert.equal((await admin.c.del(`/users/${beto.data.user.id}`)).status, 200);
  const after = (await body(await ana.c.get("/shared-tasks"))).tasks.find((x) => x.id === t.id);
  assert.equal(after.assignee, null);
});

// ---------------------------------------------------------------- recuperação de senha

test("cadastro devolve código de recuperação e o servidor não guarda o código em texto", async () => {
  const ctx = makeCtx();
  const { data } = await register(ctx, "Dora Alves");
  assert.match(data.recoveryCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const raw = [...ctx.store._dump?.().values?.() ?? []].map((e) => Buffer.from(e.bytes).toString("utf8")).join("\n");
  if (ctx.store._dump) assert.ok(!raw.includes(data.recoveryCode.replaceAll("-", "")));
});

test("recuperar senha com nome + código: troca a senha, derruba outros aparelhos e troca o código", async () => {
  const ctx = makeCtx();
  const { c, data } = await register(ctx, "Dora Alves", "Av@2026x");
  const other = makeClient(ctx);
  const outro = await other.post("/auth/login", { name: "Dora Alves", password: "Av@2026x" });
  assert.equal(outro.status, 200);

  const guest = makeClient(ctx);
  const ok = await guest.post("/auth/recover", { name: "dora alves", code: data.recoveryCode.toLowerCase(), next: "Nova#2027" });
  assert.equal(ok.status, 200);
  const res = await body(ok);
  assert.notEqual(res.recoveryCode, data.recoveryCode);
  assert.equal((await body(await guest.get("/auth/me"))).user.name, "Dora Alves");

  assert.equal((await other.get("/auth/me")).status, 200);
  assert.equal((await body(await other.get("/auth/me"))).user, null); // sessão antiga caiu
  assert.equal((await body(await c.get("/auth/me"))).user, null);

  const login = makeClient(ctx);
  assert.equal((await login.post("/auth/login", { name: "Dora Alves", password: "Av@2026x" })).status, 401);
  assert.equal((await login.post("/auth/login", { name: "Dora Alves", password: "Nova#2027" })).status, 200);

  // o código antigo não vale mais
  const reuse = await makeClient(ctx).post("/auth/recover", { name: "Dora Alves", code: data.recoveryCode, next: "Outra#2028" });
  assert.equal(reuse.status, 401);
});

test("recuperação: código errado, senha fraca, conta inexistente e bloqueio de 1 minuto", async () => {
  const ctx = makeCtx();
  const { data } = await register(ctx, "Dora Alves");
  const c = makeClient(ctx);
  assert.equal((await c.post("/auth/recover", { name: "Dora Alves", code: data.recoveryCode, next: "fraca" })).status, 400);
  assert.equal((await c.post("/auth/recover", { name: "Dora Alves", code: "ABCD-EFGH-JKLM", next: "Nova#2027" })).status, 401);
  assert.equal((await c.post("/auth/recover", { name: "Fulano Inexistente", code: "ABCD-EFGH-JKLM", next: "Nova#2027" })).status, 401);
  assert.equal((await c.post("/auth/recover", { name: "Dora Alves", code: "curto", next: "Nova#2027" })).status, 400);
  for (let i = 0; i < 4; i++) await c.post("/auth/recover", { name: "Dora Alves", code: "ABCD-EFGH-JKLM", next: "Nova#2027" });
  const blocked = await c.post("/auth/recover", { name: "Dora Alves", code: data.recoveryCode, next: "Nova#2027" });
  assert.equal(blocked.status, 429);
  ctx.advance(61_000);
  assert.equal((await c.post("/auth/recover", { name: "Dora Alves", code: data.recoveryCode, next: "Nova#2027" })).status, 200);
});

test("conta antiga (sem código) gera um código novo com a senha atual", async () => {
  const ctx = makeCtx();
  const { c } = await register(ctx, "Dora Alves", "Av@2026x");
  assert.equal((await c.post("/auth/recovery-code", { current: "errada#1" })).status, 400);
  const r = await body(await c.post("/auth/recovery-code", { current: "Av@2026x" }));
  assert.match(r.recoveryCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const guest = makeClient(ctx);
  assert.equal((await guest.post("/auth/recover", { name: "Dora Alves", code: r.recoveryCode, next: "Nova#2027" })).status, 200);
  assert.equal((await makeClient(ctx).post("/auth/recovery-code", { current: "x" })).status, 401);
});

test("administrador remove do quadro/ranking os cartões de conta excluída (e só dela)", async () => {
  const { admin, ana, beto } = await team();
  const bid = beto.data.user.id;
  const listIds = async () => (await body(await admin.c.get("/team"))).people.map((p) => p.id);
  assert.ok((await listIds()).includes(bid));
  // conta ativa não pode ser tirada do quadro
  assert.equal((await admin.c.del(`/team/${bid}`)).status, 400);
  assert.equal((await admin.c.del(`/users/${bid}`)).status, 200);
  // membro não pode
  assert.equal((await ana.c.del(`/team/${bid}`)).status, 403);
  assert.equal((await admin.c.del(`/team/${bid}`)).status, 200);
  const ids = await listIds();
  assert.ok(!ids.includes(bid));
  assert.ok(ids.includes(ana.data.user.id));
  assert.equal((await admin.c.del(`/team/${bid}`)).status, 404);
});

test("assistente: qualquer pessoa adiciona cartões no quadro de um colega, mas não altera os existentes", async () => {
  const { makeCtx: mk, register: reg, body: bd } = await import("./helpers.mjs");
  const ctx = mk();
  await reg(ctx, "Chefe Admin");
  const ana = await reg(ctx, "Ana Souza");
  const beto = await reg(ctx, "Beto Lima");
  const B = beto.data.user.id;
  const r = await ana.c.post(`/team/${B}/cards`, { cards: [{ id: "c1", title: "Revisar planilha", due: "2026-11-06", priority: "alto", notes: "15:00" }] });
  assert.equal(r.status, 201);
  const team = await bd(await beto.c.get("/team"));
  const card = team.people.find((p) => p.id === B).items.find((i) => i.id === "c1");
  assert.equal(card.title, "Revisar planilha");
  assert.equal(card.status, "a_fazer");
  assert.equal(card.assigned_by, "Ana Souza");
  assert.equal(card.priority, "alto");
  // Ana não pode reescrever o quadro do Beto
  assert.equal((await ana.c.put(`/team/${B}`, { items: [] })).status, 403);
});

test("atender: colega assume e conclui a solicitação de outro; autoria registrada", async () => {
  const { makeCtx: mk, register: reg, body: bd } = await import("./helpers.mjs");
  const ctx = mk();
  await reg(ctx, "Chefe Admin");
  const ana = await reg(ctx, "Ana Souza");
  const beto = await reg(ctx, "Beto Lima");
  const caio = await reg(ctx, "Caio Reis");
  const B = beto.data.user.id;
  // Beto cria um cartão no próprio quadro: o servidor registra quem criou
  assert.equal((await beto.c.put(`/team/${B}`, { base: [], items: [{ id: "s1", title: "Preciso de ajuda com o Forms", status: "a_fazer" }] })).status, 200);
  const card = async () => (await bd(await beto.c.get("/team"))).people.find((p) => p.id === B).items.find((i) => i.id === "s1");
  assert.equal((await card()).created_by, "Beto Lima");
  // Ana atende
  const r = await ana.c.post(`/team/${B}/cards/s1/atender`, { status: "em_andamento" });
  assert.equal(r.status, 200);
  let c = await card();
  assert.equal(c.status, "em_andamento");
  assert.equal(c.taken_by.name, "Ana Souza");
  // Caio não pode tomar nem concluir o que a Ana já está atendendo
  assert.equal((await caio.c.post(`/team/${B}/cards/s1/atender`, { status: "concluida" })).status, 409);
  // Ana conclui
  assert.equal((await ana.c.post(`/team/${B}/cards/s1/atender`, { status: "concluida" })).status, 200);
  c = await card();
  assert.equal(c.status, "concluida");
  assert.equal(c.done_by, "Ana Souza");
  assert.ok(c.completed_at);
  // o dono não consegue apagar a autoria ao salvar o quadro
  const items = (await bd(await beto.c.get("/team"))).people.find((p) => p.id === B).items;
  await beto.c.put(`/team/${B}`, { base: items, items: items.map((i) => ({ ...i, title: "Forms ok", created_by: "X", taken_by: null })) });
  c = await card();
  assert.equal(c.title, "Forms ok");
  assert.equal(c.created_by, "Beto Lima");
  assert.equal(c.taken_by.name, "Ana Souza");
  // status inválido
  assert.equal((await ana.c.post(`/team/${B}/cards/s1/atender`, { status: "x" })).status, 400);
});

test("importar do site antigo: junta no quadro de quem já tem conta e guarda para quem ainda vai criar", async () => {
  const { makeCtx: mk, register: reg, body: bd } = await import("./helpers.mjs");
  const ctx = mk();
  const admin = await reg(ctx, "Victor Andrade");
  const ana = await reg(ctx, "Ana Souza");
  const people = [
    { name: "Victor Andrade", items: [{ id: "o1", title: "Lista de presença", status: "concluida", completed_at: "2026-11-03T12:00:00Z" }] },
    { name: "Ana Souza", items: [{ id: "o2", title: "Revisão da revista", status: "a_fazer" }] },
    { name: "Ayla Santos", items: [{ id: "o3", title: "Atualizar painel", status: "em_andamento" }] },
  ];
  // membro comum não pode
  assert.equal((await ana.c.post("/admin/import-team", { people })).status, 403);
  const r = await bd(await admin.c.post("/admin/import-team", { people }));
  assert.deepEqual(r.merged.sort(), ["Ana Souza", "Victor Andrade"]);
  assert.deepEqual(r.pending, ["Ayla Santos"]);
  assert.equal(r.cards, 3);
  // repetir não duplica
  const r2 = await bd(await admin.c.post("/admin/import-team", { people }));
  assert.equal(r2.cards, 0);
  let team = await bd(await admin.c.get("/team"));
  assert.ok(team.people.find((p) => p.name === "Ana Souza").items.some((i) => i.id === "o2"));
  // Ayla cria a conta e já encontra os cartões dela
  await reg(ctx, "Ayla Santos");
  team = await bd(await admin.c.get("/team"));
  const ayla = team.people.find((p) => p.name === "Ayla Santos");
  assert.equal(ayla.items.length, 1);
  assert.equal(ayla.items[0].title, "Atualizar painel");
});

test("importar do sistema antigo (como importar favoritos): entra com o login antigo e traz quadro, tarefas compartilhadas e dados pessoais", async () => {
  const { makeCtx: mk, register: reg, body: bd } = await import("./helpers.mjs");
  const { handle } = await import("../netlify/functions/lib/app.mjs");
  // sistema antigo
  const old = mk();
  const oV = await reg(old, "Victor Andrade", "Antiga@2026");
  const oA = await reg(old, "Ana Souza");
  const oVid = oV.data.user.id;
  await oV.c.put(`/team/${oVid}`, { base: [], items: [{ id: "v1", title: "Fechar presença", status: "concluida" }] });
  await oV.c.post(`/team/${oA.data.user.id}/cards`, { cards: [{ id: "a1", title: "Revisar revista" }] });
  await oV.c.post("/shared-tasks", { title: "Reunião de alinhamento", visibility: "equipe", due_date: "2026-11-10" });
  const pessoal = new TextEncoder().encode('{"tasks":[1,2,3]}');
  const put = await oV.c.call("PUT", "/data", pessoal, { "x-force": "1" });
  assert.equal(put.status, 200);
  // sistema novo, ligado ao antigo
  const neo = mk();
  neo.fetch = (url, init) => handle(new Request(url, init), old);
  const nV = await reg(neo, "Victor Andrade");
  await reg(neo, "Ana Souza");
  // senha errada do antigo
  const bad = await nV.c.post("/import/old", { name: "Victor Andrade", password: "errada" });
  assert.equal(bad.status, 400);
  const r = await nV.c.post("/import/old", { name: "Victor Andrade", password: "Antiga@2026" });
  assert.equal(r.status, 200);
  const j = await bd(r);
  assert.equal(j.team.cards, 2);
  assert.equal(j.shared.added, 1);
  assert.equal(j.mine.status, "importado");
  const team = await bd(await nV.c.get("/team"));
  assert.ok(team.people.find((p) => p.name === "Ana Souza").items.some((i) => i.title === "Revisar revista"));
  const st = await bd(await nV.c.get("/shared-tasks"));
  assert.ok(st.tasks.some((t) => t.title === "Reunião de alinhamento" && t.owner === nV.data.user.id));
  const data = await nV.c.get("/data");
  assert.equal(new TextDecoder().decode(new Uint8Array(await data.arrayBuffer())), '{"tasks":[1,2,3]}');
  // de novo: não duplica e não sobrescreve os dados pessoais sem pedir
  const j2 = await bd(await nV.c.post("/import/old", { name: "Victor Andrade", password: "Antiga@2026" }));
  assert.equal(j2.team.cards, 0);
  assert.equal(j2.shared.added, 0);
  assert.equal(j2.mine.status, "ja_tem_dados");
});

test("evento de vários dias e cor do evento ficam salvos na tarefa e a equipe toda vê", async () => {
  const { ana, beto } = await team();
  const r = await ana.c.post("/shared-tasks", { title: "Folga fim de ano", visibility: "equipe", due_date: "2026-12-28", end_date: "2027-01-02", color: "#E11D48" });
  assert.equal(r.status, 201);
  const t = await body(r);
  assert.equal(t.end_date, "2027-01-02");
  assert.equal(t.color, "#e11d48");
  const seen = (await body(await beto.c.get("/shared-tasks"))).tasks.find((x) => x.id === t.id);
  assert.equal(seen.end_date, "2027-01-02");
  assert.equal(seen.color, "#e11d48");
  // dono troca a cor; data final antes do início é recusada; sem data de início também
  assert.equal((await body(await ana.c.patch(`/shared-tasks/${t.id}`, { color: "#18794e" }))).color, "#18794e");
  assert.equal((await ana.c.patch(`/shared-tasks/${t.id}`, { end_date: "2026-12-01" })).status, 400);
  assert.equal((await ana.c.post("/shared-tasks", { title: "Sem início", end_date: "2026-12-05" })).status, 400);
  assert.equal((await ana.c.patch(`/shared-tasks/${t.id}`, { color: "vermelho" })).status, 400);
  // fim igual ao início vira evento de um dia
  assert.equal((await body(await ana.c.patch(`/shared-tasks/${t.id}`, { end_date: "2026-12-28" }))).end_date, null);
});
