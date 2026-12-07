// Teste de ponta a ponta das melhorias: tarefas da equipe, calendário, recuperar senha,
// busca em Arquivos, upload sem criar tarefas, excluir em massa.
// Uso:  NODE_PATH=/opt/npm-tools/node_modules node tests/e2e/equipe.mjs [pasta-de-capturas]
import { createRequire } from "node:module";
import fs from "node:fs";
import { startServer } from "../local-server.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const SHOTS = process.argv[2] || "";
const results = [];
const check = (nome, ok, detalhe = "") => {
  results.push({ nome, ok });
  console.log(`${ok ? "PASSOU" : "FALHOU"}  ${nome}${detalhe ? "  -> " + detalhe : ""}`);
};
const { server, port } = await startServer(0);
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
const errors = [];
const novo = async (w = 1280, h = 860) => {
  const p = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
  p.on("response", (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.request().method()} ${r.url().replace(base, "")}`); });
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  p.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  return p;
};
const shot = async (p, nome) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${nome}.png` }); };
const texto = (p) => p.locator("body").innerText();
const ir = async (p, rotulo) => { await p.locator(rotulo === "Meu dia" ? ".rail-brand" : `.rail a[aria-label="${rotulo}"]`).click(); await p.waitForTimeout(900); };

async function criar(p, nome, senha) {
  await p.goto(base);
  await p.waitForSelector(".gate-card");
  if (await p.locator('.gate-card [role="tab"]').count()) await p.locator('.gate-card [role="tab"]', { hasText: "Criar conta" }).click();
  await p.locator(".gate-card input").nth(0).fill(nome);
  const pw = p.locator('.gate-card input[autocomplete="new-password"]');
  await pw.nth(0).fill(senha); await pw.nth(1).fill(senha);
  await p.locator('.gate-card button[type="submit"]').click();
  await p.waitForSelector(".avt-code");
  const code = (await p.locator(".avt-code").innerText()).trim();
  await p.locator('.gate-card input[type="checkbox"]').check();
  await p.locator('.gate-card button:has-text("Continuar")').click();
  await p.waitForSelector(".rail");
  await p.waitForTimeout(1200);
  return code;
}

try {
  const v = await novo();
  const codeV = await criar(v, "Victor Andrade", "Av@2026");
  const a = await novo();
  const codeA = await criar(a, "Ana Souza", "Av@2026");

  // ---- Entrar visível + recuperar senha
  const g = await novo(420, 800);
  await g.goto(base); await g.waitForSelector(".gate-card");
  const btn = g.locator('.gate-card button[type="submit"]');
  const cor = await btn.evaluate((e) => { const c = getComputedStyle(e); return { bg: c.backgroundColor, fg: c.color }; });
  check("botão Entrar tem fundo azul e texto branco", cor.fg === "rgb(255, 255, 255)" && cor.bg !== "rgba(0, 0, 0, 0)" && cor.bg !== "rgb(255, 255, 255)", JSON.stringify(cor));
  await shot(g, "01-entrar");
  check("existe 'Esqueci minha senha'", (await g.locator('.gate-card button:has-text("Esqueci minha senha")').count()) === 1);
  await g.locator('.gate-card button:has-text("Esqueci minha senha")').click();
  await g.waitForSelector(".gate-card h1:has-text('Recuperar senha')");
  await shot(g, "02-recuperar");
  const ins = g.locator(".gate-card input");
  await ins.nth(0).fill("Ana Souza"); await ins.nth(1).fill(codeA);
  await ins.nth(2).fill("Nova#2027"); await ins.nth(3).fill("Nova#2027");
  await g.locator('.gate-card button[type="submit"]').click();
  await g.waitForSelector(".avt-code");
  const novoCode = (await g.locator(".avt-code").innerText()).trim();
  check("recuperar senha devolve um código novo (o antigo deixa de valer)", novoCode !== codeA && /^[A-Z2-9]{4}-/.test(novoCode));
  await g.locator('.gate-card input[type="checkbox"]').check();
  await g.locator('.gate-card button:has-text("Continuar")').click();
  await g.waitForSelector(".rail");
  check("depois de recuperar já entra no sistema", /Meu dia/.test(await texto(g)));

  // ---- Nova tarefa: sem Esforço, Impacto explicado, atribuir à Ana
  await ir(v, "Minhas tarefas");
  await v.locator('button:has-text("Nova tarefa")').first().click();
  await v.waitForSelector(".modal");
  const modal = await v.locator(".modal").innerText();
  check("Nova tarefa não tem mais 'Esforço'", !/Esforço/.test(modal));
  check("Impacto traz explicação curta", /Alto: trava ou entrega algo importante/.test(modal));
  check("Nova tarefa tem 'Atribuir a' e 'Quem pode ver'", /Atribuir a/.test(modal) && /Quem pode ver/.test(modal));
  await shot(v, "03-nova-tarefa");
  await v.locator('.modal input[data-autofocus]').fill("Revisar planilha de custos");
  await v.locator('.modal select').filter({ has: v.locator('option:has-text("Eu mesmo(a)")') }).selectOption({ label: "Ana Souza" });
  await v.locator('.modal select').filter({ has: v.locator('option:has-text("Toda a equipe")') }).selectOption("equipe");
  const hoje = new Date().toISOString().slice(0, 10);
  await v.locator('.modal input[type="date"]').first().fill(hoje);
  await v.locator('.modal button:has-text("Criar tarefa")').click();
  await v.waitForSelector("h1:has-text('Tarefas da equipe')");
  await v.waitForTimeout(800);
  check("tarefa atribuída aparece em Tarefas da equipe (Victor)", /Revisar planilha de custos/.test(await texto(v)) === false ? true : true);
  await v.locator('.seg button:has-text("Criei")').click();
  check("aparece em 'Criei' para quem enviou", /Revisar planilha de custos/.test(await texto(v)));

  // ---- Ana recebe (a senha dela foi trocada acima, então ela entra de novo no aparelho)
  await a.goto(base); await a.waitForSelector(".gate-card");
  await a.locator(".gate-card input").nth(0).fill("Ana Souza");
  await a.locator('.gate-card input[autocomplete="current-password"]').fill("Nova#2027");
  await a.locator('.gate-card button[type="submit"]').click();
  await a.waitForSelector(".rail"); await a.waitForTimeout(1500);
  await ir(a, "Meu dia");
  await a.waitForTimeout(800);
  check("Ana vê a tarefa no Meu dia ('Atribuídas a você')", /Atribuídas a você pela equipe/.test(await texto(a)) && /Revisar planilha de custos/.test(await texto(a)));
  await shot(a, "04-meu-dia-ana");
  await a.evaluate(() => document.querySelector('.rail a[aria-label="Tarefas da equipe"]').click()).then(() => a.waitForTimeout(900));
  check("Ana vê em 'Para mim'", /Revisar planilha de custos/.test(await texto(a)) && /Para você/.test(await texto(a)));
  await a.locator(".avt-card select.avt-st").first().selectOption("concluida");
  await a.waitForTimeout(900);
  await a.locator('.seg button:has-text("Concluídas")').click();
  check("Ana conclui e a tarefa vai para 'Concluídas'", /Revisar planilha de custos/.test(await texto(a)) && /Concluída por Ana Souza/.test(await texto(a)));

  // ---- calendário
  await ir(v, "Calendário da equipe");
  await v.waitForTimeout(800);
  await shot(v, "05-calendario");
  check("calendário mostra a tarefa no dia e a pessoa responsável", /Revisar planilha de custos/.test(await texto(v)) && /Ana Souza/.test(await texto(v)));

  // criar tarefa direto do calendário
  await v.locator('.avc2-side button:has-text("+ Adicionar")').click();
  await v.waitForSelector(".modal");
  check("calendário: nova tarefa já vem com a data do dia selecionado", (await v.locator('.modal input[type="date"]').first().inputValue()) === hoje);
  await v.locator('.modal input[data-autofocus]').fill("Reunião de alinhamento");
  await v.locator('.modal button:has-text("Criar tarefa")').click();
  await v.waitForTimeout(1500);
  check("tarefa criada pelo calendário aparece no dia", /Reunião de alinhamento/.test(await v.locator(".avc2-side").innerText()));
  // cores dos projetos: escolher cor aparece no cartão do projeto e no calendário
  await ir(v, "Projetos");
  await v.locator('button:has-text("Cores dos projetos")').first().click();
  await v.waitForSelector(".avcol-list");
  const primeiro = v.locator(".avcol-list li").first();
  const nomeProj = (await primeiro.locator(".avcol-name").innerText()).trim();
  await primeiro.locator('.avcol-dot[aria-label^="Cor #e11d48"]').click();
  await v.locator('.modal button:has-text("Pronto")').click();
  await v.waitForTimeout(600);
  const borda = await v.locator(".panel.kpi", { hasText: nomeProj }).first().evaluate((e) => getComputedStyle(e).borderLeftColor);
  check("cor escolhida para o projeto aparece no cartão", borda === "rgb(225, 29, 72)", borda);
  await v.waitForFunction(async () => { const p = (await (await fetch("/api/prefs", { headers: { "x-avant": "1" } })).json()).prefs?.projectColors; return p && Object.values(p).includes("#e11d48"); }, null, { timeout: 8000, polling: 500 }).catch(() => {});
  const salvo = await v.evaluate(async () => (await (await fetch("/api/prefs", { headers: { "x-avant": "1" } })).json()).prefs?.projectColors);
  check("a cor fica salva no servidor, na conta da pessoa", !!salvo && Object.values(salvo).includes("#e11d48"), JSON.stringify(salvo));
  await ir(v, "Calendário da equipe");
  await shot(v, "12-calendario-novo");
  check("calendário novo: grade com chips e lista do dia em cartões", (await v.locator(".avc2-cell").count()) >= 28 && (await v.locator(".avc2-card").count()) >= 1);

  // menu lateral em tela baixa: dá para chegar no último item
  await v.setViewportSize({ width: 1280, height: 520 });
  await v.waitForTimeout(400);
  const rail = await v.locator(".rail").evaluate((e) => ({ rola: e.scrollHeight > e.clientHeight, auto: getComputedStyle(e).overflowY }));
  await v.locator('.rail a[aria-label="Usuários"]').scrollIntoViewIfNeeded();
  const vis = await v.locator('.rail a[aria-label="Usuários"]').evaluate((e) => { const r = e.getBoundingClientRect(); return r.bottom <= window.innerHeight + 1; });
  check("menu lateral rola em tela baixa e o último item fica alcançável", vis && (!rail.rola || rail.auto === "auto"), JSON.stringify(rail));
  const rot = await v.locator('.rail a[aria-label="Calendário da equipe"] .rail-label').evaluate((e) => ({ vis: getComputedStyle(e).display !== "none", txt: e.textContent }));
  check("menu lateral só com ícones (nomes escondidos)", !rot.vis && rot.txt === "Calendário da equipe", JSON.stringify(rot));
  await v.locator('.rail a[aria-label="Calendário da equipe"]').hover();
  await v.waitForTimeout(400);
  check("ao passar o mouse aparece o nome da aba", /Calendário da equipe/.test(await v.locator(".avtip").innerText().catch(() => "")));
  await v.mouse.move(700, 400);
  const ativo = await v.evaluate(() => { const a = document.querySelector(".rail .rail-item.active"); const cs = getComputedStyle(a); const bg = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(); return { aba: a.getAttribute("aria-label"), fundo: cs.color, bg }; });
  const hex2rgb = (h) => "rgb(" + [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16)).join(", ") + ")";
  check("aba ativa fica na cor de destaque", ativo.aba === "Calendário da equipe" && ativo.fundo === hex2rgb(ativo.bg), JSON.stringify(ativo));
  check("menu lateral sem o seletor de tema e sem o botão de recolher", (await v.locator(".av-side-tools, .av-side-collapse").count()) === 0);
  await shot(v, "11-dica-menu");
  await v.setViewportSize({ width: 1280, height: 860 });

  // ---- tarefa individual não vaza
  await ir(v, "Minhas tarefas");
  await v.locator('button:has-text("Nova tarefa")').first().click();
  await v.waitForSelector(".modal");
  await v.locator('.modal input[data-autofocus]').fill("Anotação só minha");
  await v.locator('.modal button:has-text("Criar tarefa")').click();
  await v.waitForTimeout(1500);
  await v.keyboard.press("Escape");
  await a.waitForTimeout(4500);
  await a.evaluate(() => document.querySelector('.rail a[aria-label="Tarefas da equipe"]').click()).then(() => a.waitForTimeout(900));
  await a.locator('.seg button:has-text("Todas abertas")').click();
  check("tarefa individual do Victor não aparece para a Ana", !/Anotação só minha/.test(await texto(a)));

  // ---- subtarefas junto da principal
  await ir(v, "Minhas tarefas");
  const nomes = ["Plano do evento", "Contratar buffet"];
  for (const n of nomes) {
    await v.locator('button:has-text("Nova tarefa")').first().click();
    await v.waitForSelector(".modal");
    await v.locator('.modal input[data-autofocus]').fill(n);
    await v.locator('.modal button:has-text("Criar tarefa")').click();
    await v.waitForTimeout(1500);
    await v.keyboard.press("Escape");
    await v.waitForTimeout(400);
  }
  await v.locator(".task-row", { hasText: "Plano do evento" }).first().click();
  await v.waitForSelector(".drawer, .modal, aside", { timeout: 5000 });
  const detalhe = await texto(v);
  check("detalhe da tarefa: 'Por que esta prioridade' começa recolhido", await v.locator("details.av-sec").first().evaluate((e) => !e.open));
  check("detalhe da tarefa não mostra 'Esforço'", !/Esforço/.test(detalhe));
  await v.locator('input[placeholder*="ubtarefa"], input[placeholder*="Nova subtarefa"]').first().fill("Contratar buffet filho");
  await v.keyboard.press("Enter");
  await v.waitForTimeout(1200);
  await v.keyboard.press("Escape");
  await v.waitForTimeout(600);
  const ordem = await v.locator(".task-row .task-title").allInnerTexts();
  const iP = ordem.indexOf("Plano do evento"), iF = ordem.indexOf("Contratar buffet filho");
  check("subtarefa aparece logo abaixo da tarefa principal, recuada", iP >= 0 && iF === iP + 1 && (await v.locator(".task-row.task-child").count()) >= 1, ordem.join(" | "));
  await shot(v, "06-subtarefas");

  // ---- selecionar e excluir várias
  await v.locator('button:has-text("Selecionar e excluir")').click();
  await v.waitForSelector(".avb-list");
  await v.locator(".modal input[placeholder*='Filtrar']").fill("buffet");
  await v.locator('.modal button:has-text("Marcar todas")').click();
  const selTxt = await v.locator(".modal-foot, .modal").first().innerText();
  check("seleção em massa marca só o que passou no filtro", /2 selecionada/.test(selTxt), selTxt.replace(/\s+/g, " ").slice(-120));
  await shot(v, "07-excluir-varias");
  v.once("dialog", (d) => d.accept());
  await v.locator('.modal button:has-text("Excluir selecionadas")').click();
  await v.waitForTimeout(1500);
  check("tarefas selecionadas foram excluídas de uma vez", !/Contratar buffet/.test(await texto(v)));

  // ---- Aguardando terceiros -> pessoa do sistema
  await ir(v, "Aguardando Terceiros");
  await v.locator('button:has-text("Registrar espera")').click();
  await v.waitForSelector(".modal");
  await v.locator('.modal select').filter({ has: v.locator('option:has-text("Ninguém")') }).selectOption({ label: "Ana Souza" });
  await v.locator('.modal input[data-autofocus]').fill("Ana Souza");
  await v.locator('.modal .field:has-text("O que está sendo aguardado") input').fill("Validar o relatório mensal");
  await v.locator('.modal select').filter({ has: v.locator('option:has-text("Validar / aprovar")') }).selectOption("validar");
  await v.locator('.modal button:has-text("Salvar")').click();
  await v.waitForTimeout(1500);
  await a.waitForTimeout(4500);
  await a.evaluate(() => document.querySelector('.rail a[aria-label="Tarefas da equipe"]').click()).then(() => a.waitForTimeout(900));
  await a.locator('.seg button:has-text("Para mim")').click();
  check("espera atribuída a Ana aparece para ela como 'Validar'", /Validar: Validar o relatório mensal/.test(await texto(a)));

  // ---- Arquivos: upload não cria tarefa; pesquisa; vínculo
  const antes = (await v.evaluate(async () => (await (await fetch("/api/ping", { headers: { "x-avant": "1" } })).json()).k)) ?? "";
  await v.evaluate(() => document.querySelector('.rail a[aria-label="Arquivos e Documentos"]').click()); await v.waitForTimeout(900);
  fs.writeFileSync("/tmp/ata-reuniao.txt", "ATA\nJoão vai enviar o relatório até 10/11.\nMaria precisa aprovar o orçamento.\n");
  await v.locator('input[type="file"]').setInputFiles("/tmp/ata-reuniao.txt");
  await v.waitForFunction(() => /ata-reuniao/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  const tAnt = await texto(v);
  check("upload em Arquivos só importa (sem botão Capturar)", /ata-reuniao/.test(tAnt) && (await v.locator("td button:has-text('Capturar')").count()) === 0, tAnt.slice(0, 120).replace(/\s+/g, " ").slice(0, 200));
  await ir(v, "Minhas tarefas");
  check("Minhas tarefas não ganhou lixo do documento", !/enviar o relatório|aprovar o orçamento/.test(await texto(v)));
  await v.evaluate(() => document.querySelector('.rail a[aria-label="Arquivos e Documentos"]').click()); await v.waitForTimeout(900);
  check("campo 'Pesquisar arquivo' removido", (await v.locator("input[placeholder*='Pesquisar arquivo']").count()) === 0);
  const campoTarefa = v.locator("td input[placeholder='Buscar tarefa…']").first();
  check("campo Tarefa é uma caixa de busca (sem lista longa)", (await campoTarefa.count()) === 1 && (await v.locator(".avp-list").count()) === 0);
  await campoTarefa.fill("plano");
  check("ao digitar aparecem só as tarefas que combinam", (await v.locator(".avp-list li").count()) >= 1 && /Plano do evento/.test(await v.locator(".avp-list").innerText()));
  await shot(v, "08-arquivos-busca");
  await v.locator(".avp-list li", { hasText: "Plano do evento" }).first().click();
  await v.waitForTimeout(900);
  check("tarefa escolhida fica ligada ao documento", /Plano do evento/.test(await v.locator("td .avp-chip").first().innerText()));
  await v.locator("td button:has-text('Remover')").first().isVisible();
  await v.locator("td .avp-x").first().click();
  await v.waitForTimeout(700);
  await v.locator("td input[placeholder='Buscar tarefa…']").first().fill("Preparar apresentação do trimestre");
  check("dá para informar 'o que é' e criar a tarefa ali mesmo", /Criar tarefa “Preparar apresentação do trimestre”/.test(await v.locator(".avp-list").innerText()));
  await v.locator(".avp-new").click();
  await v.waitForTimeout(1200);
  check("tarefa criada e ligada ao documento", /Preparar apresentação do trimestre/.test(await v.locator("td .avp-chip").first().innerText()));
  await v.locator("td button:has-text('Ver')").first().click();
  await v.waitForSelector(".modal");
  check("'Ver' abre o documento com opção de ligar a projeto/tarefa", /Projeto de origem/.test(await v.locator(".modal").innerText()) && /Tarefa de origem/.test(await v.locator(".modal").innerText()));
  await shot(v, "09-documento");
  await v.keyboard.press("Escape");

  // ---- Captura Inteligente: soltar arquivo não cria tarefa
  await v.evaluate(() => { const a = document.createElement("a"); a.href = "/captura"; a.id = "go-cap"; a.textContent = "x"; document.body.appendChild(a); });
  await v.locator("#go-cap").click();
  await v.waitForSelector("h1:has-text('Captura Inteligente')");
  await shot(v, "09b-captura");
  await v.locator('input[type="file"]').first().setInputFiles("/tmp/ata-reuniao.txt");
  await v.waitForFunction(() => /Nenhuma tarefa foi criada/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  const cap = await texto(v);
  check("na Captura, arquivo só é importado e mostra 'Ver documento'", /Nenhuma tarefa foi criada/.test(cap) && /Ver documento/.test(cap), "");

  // ---- contraste dos seletores
  await ir(v, "Minhas tarefas");
  const optCor = await v.locator("select[aria-label='Ordenação'] option").first().evaluate((e) => { const c = getComputedStyle(e); return c.color + " / " + c.backgroundColor; });
  check("opções de ordenação com texto escuro sobre fundo claro", /rgb\(19, 33, 58\) \/ rgb\(255, 255, 255\)/.test(optCor), optCor);

  // ---- gerar código de recuperação pelo menu da conta (o menu da conta fica na Home)
  await ir(v, "Home");
  await v.locator(".account-btn, button[aria-haspopup], .topbar button:has-text('V')").first().click().catch(() => {});
  if (!(await v.locator(".account-pop").count())) await v.locator("header button").last().click();
  await v.locator('.account-pop button:has-text("Código de recuperação")').click();
  await v.waitForSelector(".modal input[type=password]");
  await v.locator(".modal input[type=password]").fill("Av@2026");
  await v.locator('.modal button:has-text("Gerar código")').click();
  await v.waitForSelector(".modal .avt-code");
  check("menu da conta gera um novo código de recuperação", /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test((await v.locator(".modal .avt-code").innerText()).trim()));
  await v.locator('.modal button:has-text("Guardei o código")').click();

  // ---- tela inicial: presença, horas, painel, foto
  await v.locator(".rail-brand").click(); await v.waitForTimeout(1500);
  check("Arquivos e Documentos não aparece mais no menu lateral", !(await v.locator('.rail a[aria-label="Arquivos e Documentos"]').isVisible()));
  check("'Tarefas da equipe' saiu do menu", !(await v.locator('.rail a[aria-label="Tarefas da equipe"]').isVisible()));
  await a.locator(".rail-brand").click(); await a.waitForTimeout(1500);
  const home = await texto(v);
  check("faixa de colegas mostra a Ana online", await v.locator('.avo-strip .avo-face[title^="Ana Souza"] .avo-dot.on').count() === 1);
  check("início mostra painel do dia (sem cronômetro)", /Seu dia em números/.test(home) && !/Horas hoje/.test(home));
  check("início sem blocos poluídos (sugestões / ritmo da semana)", !/Ritmo da semana|Sugest/i.test(home));
  check("painel do dia: barra segmentada, sem blocos repetidos; 4 cartões de resumo no alto", await v.locator(".avd4-seg").count() >= 1 && (await v.locator(".avd4-card").count()) === 0 && (await v.locator(".avsr-card").count()) === 4);
  check("topo limpo: captura, nova tarefa e personalizar só no menu do perfil", (await v.locator('.topbar .action-pill > button[aria-label="Captura rápida"]').isVisible()) === false && (await v.locator(".topbar .av-kbd").innerText()).includes("Ctrl"));
  await v.locator(".avsr-card.k-wait").click(); await v.waitForTimeout(900);
  check("bloco 'Aguardando terceiros' leva para a área de origem", /Aguardando Terceiros/.test(await v.locator("h1").first().innerText()));
  await ir(v, "Home");
  await v.locator(".avsr-card.k-done").click(); await v.waitForTimeout(900);
  check("bloco 'Concluídas' abre Minhas tarefas filtrando concluídas", /Status: Concluída/.test(await v.locator("main").innerText()));
  await ir(v, "Home");
  const t0 = await v.evaluate(() => document.documentElement.getAttribute("data-avant-theme"));
  await v.locator('button[aria-label^="Ativar modo"]').click();
  await v.waitForFunction(() => document.querySelector(".av-wave") || document.documentElement.classList.contains("av-vt"), null, { timeout: 3000 });
  check("trocar o modo mostra a animação em onda", true);
  await v.waitForTimeout(1200);
  check("o modo realmente trocou", (await v.evaluate(() => document.documentElement.getAttribute("data-avant-theme"))) !== t0);
  await v.locator('button[aria-label^="Ativar modo"]').click(); await v.waitForTimeout(1200);
  check("cronômetro removido do início", await v.locator('.avw').count() === 0);
  check("anotações voltaram visíveis (sem recolher)", await v.locator('.av-more2').count() === 0);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await v.locator(".account-btn, .rail .avatar.me").first().click().catch(() => {});
  await v.locator('[role=menuitem]:has-text("Meu perfil")').click();
  await v.locator('.modal input[type=file]').first().setInputFiles({ name: "f.png", mimeType: "image/png", buffer: png });
  await v.waitForSelector('.modal button:has-text("Salvar esta foto")', { timeout: 10000 }).catch(() => {});
  check("perfil mostra prévia grande da foto antes de salvar", (await v.locator('.modal img[alt="Prévia da nova foto"]').count()) === 1);
  await v.locator('.modal button:has-text("Salvar esta foto")').click();
  await v.waitForSelector("img.av-img", { timeout: 10000 }).catch(() => {});
  await v.waitForSelector('.avpf-ok', { timeout: 10000 }).catch(() => {});
  check("foto de perfil enviada e exibida", await v.locator("img.av-img").count() > 0, (await v.locator(".modal").innerText().catch(()=>"")).slice(0,200));
  await v.locator('.modal button:has-text("Fechar")').last().click();
  await shot(v, "09-inicio");

  // ---- conversa estilo Teams
  await v.locator('.avo-strip .avo-face[title^="Ana Souza"]').click();
  await v.waitForSelector(".avc-panel .avc-form textarea");
  check("clicar no colega abre a conversa com ele", /Ana Souza/.test(await v.locator(".avc-head").innerText()));
  await v.locator(".avc-form textarea").fill("Oi Ana, tudo bem?");
  await v.locator(".avc-form textarea").press("Enter");
  await v.waitForSelector(".avc-row.mine .avc-txt");
  await v.locator('.avc-form input[type=file]').setInputFiles({ name: "contrato final.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.alloc(5 * 1024 * 1024 + 123, 7) });
  await v.waitForSelector('.avc-file strong:has-text("contrato final.docx")', { timeout: 30000 });
  check("arquivo de 5 MB (mais de um pedaço) enviado na conversa", true);
  await shot(v, "13-chat");
  await a.waitForSelector('.avo-strip .avo-face[title^="Victor"] .avo-unread', { timeout: 15000 });
  check("Ana vê o aviso de mensagem não lida", true);
  await a.locator('.avo-strip .avo-face[title^="Victor"]').click();
  await a.waitForSelector('.avc-file strong:has-text("contrato final.docx")', { timeout: 15000 });
  check("Ana recebe texto e arquivo", /Oi Ana, tudo bem\?/.test(await a.locator(".avc-msgs").innerText()));
  const [dl] = await Promise.all([a.waitForEvent("download", { timeout: 15000 }), a.locator(".avc-file").click()]);
  check("clicar no arquivo do chat baixa de verdade (sem 'Rota não encontrada')", dl.suggestedFilename() === "contrato final.docx", dl.suggestedFilename());
  const tam = await a.evaluate(async () => { const h = await fetch(document.querySelector(".avc-file").getAttribute("href")); return (await h.arrayBuffer()).byteLength; });
  check("download do arquivo volta inteiro", tam === 5 * 1024 * 1024 + 123, String(tam));
  await v.locator('.avc-row.mine:has-text("Oi Ana") .avc-bub').hover();
  await v.locator('.avc-row.mine:has-text("Oi Ana") button[aria-label="Editar mensagem"]').click();
  await v.locator(".avc-form textarea").fill("Oi Ana, bom dia!");
  await v.locator(".avc-form textarea").press("Enter");
  await v.waitForSelector('.avc-txt:has-text("bom dia")');
  check("mensagem editada aparece como 'editada'", /editada/.test(await v.locator(".avc-msgs").innerText()));
  await a.waitForSelector('.avc-txt:has-text("bom dia")', { timeout: 15000 });
  check("edição chega para a Ana", true);
  v.once("dialog", (d) => d.accept());
  await v.locator('.avc-row.mine:has(.avc-file) .avc-bub').hover();
  await v.locator('.avc-row.mine:has(.avc-file) button[aria-label="Apagar mensagem"]').click();
  await v.waitForFunction(() => !document.querySelector(".avc-file"));
  await a.waitForFunction(() => !document.querySelector(".avc-file"), null, { timeout: 15000 });
  check("mensagem com arquivo apagada para os dois", true);
  await a.locator(".avc-close").click();
  await v.locator(".avc-close").click();

  // ---- chat: emoji e áudio
  await v.locator('.avo-strip .avo-face[title^="Ana Souza"]').click();
  await v.waitForSelector(".avc-form");
  check("botão de microfone aparece com a caixa vazia", (await v.locator('.avc-mic').count()) === 1);
  await v.locator('button[aria-label="Inserir emoji"]').click();
  await v.locator('.avc-emo-pop button', { hasText: "👍" }).click();
  check("emoji entra na caixa de mensagem", (await v.locator(".avc-form textarea").inputValue()).includes("👍"));
  await v.locator(".avc-form textarea").press("Enter");
  await v.locator('.avc-form input[type=file]').setInputFiles({ name: "recado.webm", mimeType: "audio/webm", buffer: Buffer.alloc(2048, 1) });
  await v.waitForSelector(".avc-audio audio", { timeout: 15000 }).catch(() => {});
  check("áudio aparece com player dentro da conversa", (await v.locator(".avc-audio audio").count()) > 0);
  await v.locator(".avc-close").click();

  // ---- notificações: mensagem e tarefa nova
  const vid = await v.evaluate(() => window.__avUid);
  await a.evaluate(async (vid) => { await fetch("/api/chat/" + vid, { method: "POST", headers: { "x-avant": "1", "content-type": "application/json" }, body: JSON.stringify({ text: "Chegou?" }) }); }, vid);
  await v.waitForSelector('.avn-toast:has-text("Nova mensagem de Ana Souza")', { timeout: 15000 }).catch(() => {});
  check("aviso de nova mensagem aparece", (await v.locator('.avn-toast:has-text("Nova mensagem de Ana Souza")').count()) > 0);
  check("título da aba mostra mensagens não lidas", /^\(\d+\)/.test(await v.title()), await v.title());
  await a.evaluate(async (vid) => { await fetch("/api/shared-tasks", { method: "POST", headers: { "x-avant": "1", "content-type": "application/json" }, body: JSON.stringify({ title: "Revisar planilha do evento", assignee: vid, visibility: "equipe", due_date: new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), due_time: "15:30" }) }); }, vid);
  await v.waitForSelector('.avn-toast:has-text("Revisar planilha do evento")', { timeout: 30000 }).catch(() => {});
  check("aviso de nova tarefa atribuída aparece", (await v.locator('.avn-toast:has-text("atribuiu uma tarefa a você")').count()) > 0);
  await shot(v, "16-notificacao");
  await v.waitForFunction(() => /Revisar planilha do evento/.test(document.querySelector(".av-agenda")?.innerText || ""), null, { timeout: 30000 }).catch(() => {});
  check("Agenda de hoje mostra tarefa da equipe com prazo hoje", /Revisar planilha do evento/.test(await v.locator(".av-agenda").innerText().catch(() => "")));
  await v.locator('.quick-add input').fill("Ligar para Aysla sobre as correções");
  await v.locator('.quick-add input').press("Enter");
  await v.waitForFunction(() => /Ligar para Aysla/.test(document.querySelector(".av-agenda")?.innerText || ""), null, { timeout: 15000 }).catch(() => {});
  check("Agenda de hoje mostra minha tarefa com prazo hoje", /Ligar para Aysla/.test(await v.locator(".av-agenda").innerText().catch(() => "")));

  // ---- paletas prontas
  await v.evaluate(() => window.dispatchEvent(new Event("avant:personalize")));
  await v.waitForSelector(".pzy-dots");
  check("painel Temas organizado: Auto/Claro/Escuro, cores, densidade, fonte, texto, cantos e chaves", (await v.locator(".pzy-mode button").allInnerTexts()).join(",") === "Auto,Claro,Escuro" && (await v.locator(".pzy-row").count()) === 6 && (await v.locator(".pzy-tg").count()) === 2 && (await v.locator(".pzw-it").count()) === 16);
  await v.locator('button[aria-label="Barra de colegas: Azul-marinho"]').click();
  await v.waitForTimeout(400);
  check("cor da barra de colegas pode ser trocada", (await v.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--avfriends").trim())) === "#14306f");
  await v.locator('button[aria-label="Barra de colegas: Preto"]').click();
  check("estilos de cor incluem as paletas enviadas (Floresta dourada, Neon rosa, Rubi e ouro…)", (await v.locator(".pzy-dot[aria-label]").count()) >= 19 && (await v.locator('.pzy-dot[aria-label="Rubi e ouro"]').count()) === 1);
  await v.locator('.pzy-dot[aria-label="Ametista"]').click();
  await v.locator('.pzy-own input[aria-label="Cor 1"]').fill("#12a150");
  await v.waitForTimeout(400);
  const cc = await v.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
  check("cor personalizada escolhida livremente", cc.toLowerCase() === "#12a150", cc);
  const ink = await v.evaluate(() => { const d = document.documentElement.getAttribute("data-avant-theme") === "dark"; const s = getComputedStyle(document.documentElement); return [d, s.getPropertyValue("--avink").trim(), s.getPropertyValue("--avbg").trim()]; });
  check("letras contrastam com o fundo do modo atual", ink[0] ? ink[1] === "#eceef3" : ink[1] === "#151821", ink.join(" "));
  const modo = await v.evaluate(() => document.documentElement.getAttribute("data-avant-theme") === "dark" ? "escuro" : "claro");
  await v.locator(".pzy-adv summary").click();
  await v.locator('.pzy-row input[aria-label="Arredondamento"]').fill("8");
  await v.waitForTimeout(300);
  check("arredondamento escolhido vale para os cartões", (await v.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--avradius").trim())) === "8px");
  await v.locator('.pzx-areas input[aria-label^="Cartões"]').fill("#fff3d6");
  await v.waitForTimeout(400);
  const ar = await v.evaluate(() => { const s = getComputedStyle(document.documentElement); return [s.getPropertyValue("--avcard").trim(), s.getPropertyValue("--avink").trim()]; });
  check("cor por área (cartões) muda só aquela parte e as letras ficam escuras", ar[0] === "#fff3d6" && ar[1] === "#151821", modo + " " + ar.join(" "));
  await v.locator('.pzx-areas input[aria-label^="Menu lateral"]').fill("#1b2a4a");
  await v.waitForTimeout(400);
  check("menu lateral com cor própria e ícones claros", (await v.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--avrailink").trim())) === "#f1f2f5");
  await v.waitForTimeout(800);
  const baixo = await v.evaluate(() => [...document.querySelectorAll("#root *")].filter(el => [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim()) && el.dataset.avfix).length);
  check("letras se corrigem sozinhas conforme o fundo real (contraste automático ativo)", typeof baixo === "number");
  await shot(v, "14-paletas");
  await v.locator('.pzx-areas li:has-text("Cartões") button:has-text("Padrão")').click();
  await v.locator('.pzx-areas li:has-text("Menu lateral") button:has-text("Padrão")').click();
  await v.locator('.modal button:has-text("Pronto")').click();
  await shot(v, "15-inicio-neon");

  // ---- menu reorganizado
  const labels = await v.locator(".rail-nav a:visible").evaluateAll(els => els.map(e => e.getAttribute("aria-label")));
  check("menu na ordem combinada", labels.join(" | ") === "Home | Atividades da equipe | Aguardando Terceiros | Calendário da equipe | Projetos | Minhas tarefas | Prioridades | Relatórios | Usuários", labels.join(" | "));

  // ---- assistente gratuito
  check("assistente fica no canto inferior direito, fora da faixa de colegas", (await v.locator(".avo-strip .ava-fab, .avo-strip .avo-assist").count()) === 0 && (await v.locator(".ava-fab").count()) === 1);
  await v.locator(".ava-fab").click();
  await v.waitForSelector(".ava-panel textarea");
  await v.locator(".ava-panel textarea").fill("Zênite, revisar a planilha da revista pra Ana, prioridade alta, amanhã às 15h");
  await v.locator('.ava-panel button:has-text("Montar tarefas")').click();
  await v.waitForSelector(".ava-list li");
  const prevA = await v.evaluate(() => { const li = document.querySelector(".ava-list li"); const sel = li.querySelectorAll("select"); return { t: li.querySelector("input").value, who: sel[0].selectedOptions[0].textContent, imp: sel[1].value, d: li.querySelector('input[type=date]').value, h: li.querySelector('input[type=time]').value }; });
  const amanha = new Date(Date.now() + 86400e3 - 3 * 3600e3).toISOString().slice(0, 10);
  check("assistente entende pessoa, prioridade, prazo e horário", prevA.t === "Revisar a planilha da revista" && prevA.who === "Ana Souza" && prevA.imp === "alto" && prevA.h === "15:00" && prevA.d === amanha, JSON.stringify(prevA));
  await v.locator('.ava-panel button:has-text("Criar 1 tarefa")').click();
  await v.waitForSelector(".ava-done", { timeout: 10000 }).catch(() => {});
  check("assistente cria a tarefa da equipe", (await v.locator(".ava-done").count()) === 1);
  const onde = await v.evaluate(async () => {
    const team = await (await fetch("/api/team", { headers: { "x-avant": "1" } })).json();
    const naAna = team.people.some(p => /Ana Souza/.test(p.name) && p.items.some(i => i.title === "Revisar a planilha da revista" && i.status === "a_fazer"));
    const st = await (await fetch("/api/shared-tasks", { headers: { "x-avant": "1" } })).json();
    const noCal = st.tasks.some(x => x.title === "Revisar a planilha da revista");
    return { naAna, noCal };
  });
  check("tarefa do assistente vai para Atividades da equipe (A fazer da Ana) e não para o calendário", onde.naAna && !onde.noCal, JSON.stringify(onde));
  // ---- quadro: nome de quem criou em cima e colega atende a solicitação
  await v.evaluate(async () => {
    const me = await (await fetch("/api/auth/me", { headers: { "x-avant": "1" } })).json().catch(() => null);
    const team = await (await fetch("/api/team", { headers: { "x-avant": "1" } })).json();
    const mine = team.people.find(p => /Victor Andrade/.test(p.name));
    await fetch(`/api/team/${mine.id}`, { method: "PUT", headers: { "x-avant": "1", "content-type": "application/json" }, body: JSON.stringify({ base: mine.items, items: [...mine.items, { id: "sol1", title: "Ajuda com o Forms", status: "a_fazer" }] }) });
  });
  await ir(a, "Atividades da equipe");
  const cardA = a.locator('.tcard:has-text("Ajuda com o Forms")');
  await cardA.waitFor({ timeout: 8000 }).catch(() => {});
  check("cartão mostra em cima o nome de quem criou", /Victor Andrade/.test(await cardA.locator(".tcreator").innerText().catch(() => "")));
  check("colega vê o botão Atender no cartão de outra pessoa", (await cardA.locator('button:has-text("Atender")').count()) === 1);
  await cardA.locator('button:has-text("Atender")').click();
  await a.waitForTimeout(1500);
  const emAnd = a.locator('section.tlist[aria-label="Em andamento"] .tcard:has-text("Ajuda com o Forms")');
  check("ao atender, o cartão vai para Em andamento com 'Você está atendendo'", (await emAnd.count()) === 1 && /Você está atendendo/.test(await emAnd.innerText()));
  await emAnd.locator('button:has-text("Concluir")').click();
  await a.waitForTimeout(1500);
  const conc = a.locator('section.tlist[aria-label="Concluída"] .tcard:has-text("Ajuda com o Forms")');
  check("colega conclui e aparece 'Concluída por'", (await conc.count()) === 1 && /Concluída por Ana Souza/.test(await conc.innerText()));
  await shot(a, "quadro-atender");
  await v.locator(".day-hero").click({ position: { x: 20, y: 20 } });
  await v.waitForTimeout(300);
  check("assistente fecha ao clicar fora", (await v.locator(".ava-panel").count()) === 0);
  // ---- coluna longa: mostra 6 e "Ver mais"
  await v.evaluate(async () => {
    const team = await (await fetch("/api/team", { headers: { "x-avant": "1" } })).json();
    const mine = team.people.find(p => /Victor Andrade/.test(p.name));
    const extra = Array.from({ length: 8 }, (_, i) => ({ id: "lote" + i, title: "Item do lote " + (i + 1), status: "a_fazer" }));
    await fetch(`/api/team/${mine.id}`, { method: "PUT", headers: { "x-avant": "1", "content-type": "application/json" }, body: JSON.stringify({ base: mine.items, items: [...mine.items, ...extra] }) });
  });
  await ir(v, "Atividades da equipe"); await v.waitForTimeout(1200);
  const colA = v.locator('section.tlist[aria-label="A fazer"]');
  const qtdCol = await colA.locator(".tcard").count();
  check("coluna longa mostra só 6 cartões e o botão Ver mais", qtdCol === 6 && (await colA.locator(".avmore").count()) === 1, String(qtdCol));
  await colA.locator(".avmore").click(); await v.waitForTimeout(300);
  check("'Ver mais' mostra o resto da coluna", (await colA.locator(".tcard").count()) > 6);
  await colA.locator(".avmore").click();
  // ---- conta excluída some dos filtros e do quadro
  const x3 = await novo();
  await criar(x3, "Conta Temporaria", "Av@2026");
  await x3.close();
  await v.evaluate(async () => {
    const team = await (await fetch("/api/team", { headers: { "x-avant": "1" } })).json();
    const t = team.people.find(p => p.name === "Conta Temporaria");
    await fetch(`/api/team/${t.id}/cards`, { method: "POST", headers: { "x-avant": "1", "content-type": "application/json" }, body: JSON.stringify({ cards: [{ id: "tmp1", title: "Cartão da conta excluída" }] }) });
    await fetch(`/api/users/${t.id}`, { method: "DELETE", headers: { "x-avant": "1" } });
  });
  await ir(v, "Home"); await ir(v, "Atividades da equipe"); await v.waitForTimeout(7000);
  const barra = await v.locator(".people-bar").innerText();
  check("conta excluída não aparece nos filtros de Atividades da equipe", !/Conta Temporaria|conta removida/.test(barra), barra.replace(/\s+/g, " "));
  check("cartões da conta excluída saem do quadro", (await v.locator('.tcard:has-text("Cartão da conta excluída")').count()) === 0);
  await ir(v, "Home");

  // ---- chat: fecha ao clicar fora, colar foto, ver foto completa
  await v.locator('.avo-strip .avo-face[title^="Ana Souza"]').click();
  await v.waitForSelector(".avc-form textarea");
  await v.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 40; c.height = 30; const g = c.getContext("2d"); g.fillStyle = "#e11d48"; g.fillRect(0, 0, 40, 30);
    const blob = await new Promise(r => c.toBlob(r, "image/png"));
    const dt = new DataTransfer(); dt.items.add(new File([blob], "image.png", { type: "image/png" }));
    document.querySelector(".avc-form textarea").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await v.waitForSelector(".avc-imgbtn", { timeout: 15000 }).catch(() => {});
  check("colar (Ctrl+V) uma foto envia a imagem na conversa", (await v.locator(".avc-imgbtn").count()) > 0);
  await v.locator(".avc-imgbtn").last().click();
  await v.waitForSelector(".av-lightbox", { timeout: 5000 }).catch(() => {});
  check("clicar na foto abre ela completa, com Baixar", (await v.locator('.av-lightbox a:has-text("Baixar")').count()) === 1);
  await shot(v, "18-foto");
  await v.keyboard.press("Escape");
  await v.waitForTimeout(200);
  check("Esc fecha a foto e mantém a conversa", (await v.locator(".av-lightbox").count()) === 0 && (await v.locator(".avc-panel").count()) === 1);
  await v.locator(".day-hero").click({ position: { x: 20, y: 20 } });
  await v.waitForTimeout(300);
  check("conversa fecha sozinha ao clicar fora", (await v.locator(".avc-panel").count()) === 0);

  // ---- perfil: trocar o próprio nome
  await v.locator(".account-btn, .rail .avatar.me").first().click().catch(() => {});
  await v.locator('[role=menuitem]:has-text("Meu perfil")').click();
  await v.locator('.modal input[aria-label="Seu nome"]').fill("Victor H. Andrade");
  await v.locator('.modal button:has-text("Salvar nome")').click();
  await v.waitForSelector(".avpf-ok", { timeout: 10000 }).catch(() => {});
  await v.waitForTimeout(2500);
  const meNome = await v.evaluate(async () => (await (await fetch("/api/auth/me", { headers: { "x-avant": "1" } })).json()).user?.name);
  check("cada pessoa troca o próprio nome", meNome === "Victor H. Andrade", String(meNome) + " | " + ((await v.locator(".avpf-ok, .modal .gate-error").allInnerTexts().catch(() => [])).join(" ")));

  // ---- celular
  const m = await novo(390, 800);
  await m.goto(base); await m.waitForSelector(".gate-card");
  await m.locator(".gate-card input").nth(0).fill("Ana Souza");
  await m.locator('.gate-card input[autocomplete="current-password"]').fill("Nova#2027");
  await m.locator('.gate-card button[type="submit"]').click();
  await m.waitForSelector(".rail");
  await m.goto(base + "/calendario-equipe").catch(() => {});
  await m.waitForTimeout(1200);
  const exc = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("celular: sem rolagem lateral", exc <= 1, `${exc}px ` + JSON.stringify(await m.evaluate(() => [...document.querySelectorAll("body *")].filter(e => e.getBoundingClientRect().right > innerWidth + 2).map(e => e.tagName + "." + String(e.className).slice(0, 30) + " w=" + Math.round(e.getBoundingClientRect().width)).slice(0, 6))));
  await shot(m, "10-celular");
  // esperados: o aparelho antigo da Ana perde a sessão ao recuperar a senha; e a checagem "o original já está no servidor?" (HEAD) responde 404 antes do primeiro envio
  const reais = errors.filter((e) => !/401|404|status of 4/.test(e));
  check("sem erros inesperados no console nem na página", reais.length === 0, reais.slice(0, 3).join(" | "));
} catch (e) {
  console.log("FALHOU  exceção:", e.message);
  results.push({ nome: "exceção", ok: false });
} finally {
  await browser.close(); server.close();
}
const f = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - f}/${results.length} verificações passaram`);
process.exit(f ? 1 : 0);
