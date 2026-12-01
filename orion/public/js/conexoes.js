/* ORION · Conexões (só na versão independente, fora do Claude).
   Cada pessoa liga a própria conta de e-mail e agenda, o cérebro e a voz.
   Tudo fica salvo neste navegador. */
(function () {
  'use strict';
  const P = window.ORION_PLATFORM;
  if (!P) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let instalar = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); instalar = e; if ($('#conexoes') && $('#conexoes').open) render(); });
  const G_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 01-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0012 24z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 010-4.6V6.6h-4a12 12 0 000 10.8z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A11.6 11.6 0 0012 0 12 12 0 001.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z"/></svg>';
  const M_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#F25022" d="M1 1h10.5v10.5H1z"/><path fill="#7FBA00" d="M12.5 1H23v10.5H12.5z"/><path fill="#00A4EF" d="M1 12.5h10.5V23H1z"/><path fill="#FFB900" d="M12.5 12.5H23V23H12.5z"/></svg>';

  const dlg = document.createElement('dialog');
  dlg.id = 'conexoes'; dlg.className = 'cx'; dlg.setAttribute('aria-labelledby', 'cxTitle');
  document.body.appendChild(dlg);
  let apagar = false, teste = '', testeVoz = '';
  /* chaves aparecem como pontinhos sem virar "senha": assim o navegador não pede para salvar senha a cada vez */
  const SEC = (window.CSS && CSS.supports && CSS.supports('-webkit-text-security', 'disc')) ? 'text" class="sec' : 'password';
  const SEC_ATTR = ' autocomplete="off" spellcheck="false" data-lpignore="true" data-1p-ignore="true" data-bwignore="true"';
  const cortada = k => !!k && (k.replace(/\s+/g, '').length < 60 || !/^sk-ant-/.test(k.trim()));

  function render() {
    const e = P.estado(), a = P.ajustes();
    const nomeProv = e.provedor === 'microsoft' ? 'Outlook e Calendário da Microsoft' : 'Gmail e Google Agenda';
    let mail;
    if (e.provedor) {
      mail = '<div class="cxok"><span class="cxav">' + (e.provedor === 'microsoft' ? M_ICON : G_ICON) + '</span><div><b>' + esc(e.email || 'Conta conectada') + '</b><small>' + nomeProv + (e.tokenOk ? ' · conectado' : ' · a sessão expirou') + '</small></div>' +
        '<button type="button" class="btn' + (e.tokenOk ? '' : ' hot') + '" data-act="reconectar">' + (e.tokenOk ? 'Reconectar' : 'Entrar de novo') + '</button><button type="button" class="btn" data-act="sair">Sair</button></div>' +
        (e.provedor === 'google' ? '<p class="cxnote">O Google libera o acesso por 1 hora de cada vez. Quando expirar, o ORION pede de novo no seu próximo toque.</p>' : '');
    } else {
      mail = '<div class="cxprov">' +
        '<button type="button" class="prov" data-con="google"' + (e.googleOk ? '' : ' disabled') + '>' + G_ICON + '<span><b>Entrar com Google</b><small>Gmail e Google Agenda</small></span></button>' +
        '<button type="button" class="prov" data-con="microsoft"' + (e.microsoftOk ? '' : ' disabled') + '>' + M_ICON + '<span><b>Entrar com Microsoft</b><small>Outlook, Hotmail e Office 365</small></span></button></div>' +
        (!e.googleOk || !e.microsoftOk ? '<details class="cxadv"><summary>' + (!e.googleOk && !e.microsoftOk ? 'O login ainda não foi configurado neste site' : 'Um dos logins ainda não foi configurado') + '</summary><p>Quem publicou o ORION cadastra o site no Google e na Microsoft uma única vez (veja o guia). Se você recebeu um ID, cole aqui:</p>' +
          (!e.googleOk ? '<label>ID do cliente Google<input data-k="googleClientId" value="' + esc(a.googleClientId || '') + '" placeholder="000000000000-xxxx.apps.googleusercontent.com" autocomplete="off"></label>' : '') +
          (!e.microsoftOk ? '<label>ID do aplicativo Microsoft<input data-k="microsoftClientId" value="' + esc(a.microsoftClientId || '') + '" placeholder="00000000-0000-0000-0000-000000000000" autocomplete="off"></label>' : '') + '</details>' : '');
    }
    const ia = '<div class="cxrow"><span class="cxdot ' + (e.ia && !(e.iaFonte !== 'servidor' && cortada(a.claudeKey)) ? 'ok' : '') + '"></span><p>' + (e.iaFonte === 'servidor' ? 'Liberado por quem publicou este site.' : e.iaFonte ? 'Usando a sua chave.' : 'Desligado: cole uma chave da Anthropic para o ORION pensar.') + '</p></div>' +
      (e.codigo && !a.claudeKey ? '<label>Código de acesso do site<input type="' + SEC + '" data-k="codigo" value="' + esc(a.codigo || '') + '"' + SEC_ATTR + ' placeholder="Peça a quem publicou"></label>' : '') +
      '<label>Sua chave da Anthropic <span>(opcional se o site já libera)</span><input type="' + SEC + '" data-k="claudeKey" value="' + esc(a.claudeKey || '') + '" placeholder="sk-ant-…"' + SEC_ATTR + '></label>' +
      (cortada(a.claudeKey) ? '<p class="cxnote bad">' + esc(erro({ code: 'chave_cortada', n: a.claudeKey.replace(/\s+/g, '').length })) + '</p>' : '') +
      '<div class="cxline"><div class="seg" role="group" aria-label="Nível do cérebro">' + [['rapido', 'Rápido'], ['', 'Equilibrado'], ['maximo', 'Máximo']].map(([k, t]) => '<button type="button" data-nivel="' + k + '" aria-pressed="' + ((a.nivel || '') === k) + '">' + t + '</button>').join('') + '</div>' +
      '<button type="button" class="btn" data-act="testar-ia">Testar</button><a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">Criar chave ↗</a></div>' + (teste ? '<p class="cxnote">' + esc(teste) + '</p>' : '');
    const modo = a.vozModo || 'realista';
    const voz = '<div class="seg" role="group" aria-label="Tipo de voz">' + [['realista', 'Realista'], ['navegador', 'Do navegador'], ['mudo', 'Sem voz']].map(([k, t]) => '<button type="button" data-voz="' + k + '" aria-pressed="' + (modo === k) + '">' + t + '</button>').join('') + '</div>' +
      (modo === 'realista' ? '<label>Chave da ElevenLabs <span>(voz humana de verdade)</span><input type="' + SEC + '" data-k="elevenKey" value="' + esc(a.elevenKey || '') + '" placeholder="' + (e.vozReal && !a.elevenKey ? 'Liberada por quem publicou' : 'sk_…') + '"' + SEC_ATTR + '></label>' +
        '<div class="cxvozes"><b>Voz do ORION</b><div class="seg" role="group" aria-label="Vozes prontas">' + P.vozesProntas.map(([id, t]) => '<button type="button" data-vozid="' + id + '" aria-pressed="' + ((P.vozId(a.vozOrion) || P.vozesProntas[0][0]) === id) + '">' + t + '</button>').join('') + '</div></div>' +
        '<label>Ou cole o link de uma voz da ElevenLabs <span>(vozes da Biblioteca pedem plano pago)</span><input data-k="vozOrion" value="' + esc(P.vozesProntas.some(v => v[0] === P.vozId(a.vozOrion)) ? '' : (a.vozOrion || '')) + '" placeholder="https://elevenlabs.io/voices/…" autocomplete="off" spellcheck="false"></label>' +
        (a.vozOrion && !P.vozId(a.vozOrion) ? '<p class="cxnote bad">Não achei o ID da voz nesse texto. Cole o link da página da voz.</p>' : a.vozOrion && !P.vozesProntas.some(v => v[0] === P.vozId(a.vozOrion)) ? '<p class="cxnote">Voz escolhida: ' + esc(P.vozId(a.vozOrion)) + '</p>' : '') +
        (!e.vozReal ? '<p class="cxnote">Sem chave, o ORION usa a melhor voz em português do seu navegador. No Edge, as vozes “Natural” soam bem mais humanas.</p>' : '') : '') +
      '<div class="cxline"><button type="button" class="btn" data-act="ouvir">Ouvir um teste</button><a href="https://elevenlabs.io/app/voice-library" target="_blank" rel="noopener">Escolher vozes ↗</a></div>' + (testeVoz ? '<p class="cxnote" role="status">' + esc(testeVoz) + '</p>' : e.vozErro && modo === 'realista' ? '<p class="cxnote bad">Agora o ORION está falando com a voz do navegador. Motivo: ' + esc(e.vozErro) + '</p>' : '') +
      '<div class="cxrow"><span class="cxdot ' + (e.mic ? 'ok' : '') + '"></span><p>' + (e.mic ? 'Microfone pronto: toque no centro da tela e fale.' : 'Este navegador não reconhece fala. Use o Chrome ou o Edge para falar com o ORION.') + '</p></div>';
    const app = instalar ? '<button type="button" class="btn y" data-act="instalar">Instalar o ORION neste computador</button>' : '<p class="cxnote">Para virar aplicativo: no Chrome ou no Edge, abra o menu ⋮ e escolha “Instalar ORION”. No celular, “Adicionar à tela inicial”.</p>';
    dlg.innerHTML = '<form method="dialog" class="cxf"><header><span class="dotlogo"></span><div><h2 id="cxTitle">Conexões</h2><p>Tudo fica só neste navegador. O ORION lê seus e-mails e sua agenda para te ajudar e prepara rascunhos; nada é enviado sem você.</p></div><button class="x" value="x" aria-label="Fechar">×</button></header>' +
      '<section><h3><i>1</i>E-mail e agenda</h3>' + mail + '</section>' +
      '<section><h3><i>2</i>Cérebro</h3>' + ia + '</section>' +
      '<section><h3><i>3</i>Voz e microfone</h3>' + voz + '</section>' +
      '<section><h3><i>4</i>Aplicativo</h3>' + app + '</section>' +
      '<section class="cxpriv"><h3>Privacidade</h3><p>Suas chaves, seu perfil e as entregas ficam guardados só neste navegador, neste computador.</p><button type="button" class="btn' + (apagar ? ' hot' : '') + '" data-act="apagar">' + (apagar ? 'Toque de novo para apagar tudo' : 'Apagar tudo deste navegador') + '</button></section>' +
      '<footer><span class="cxsalvo" aria-live="polite">Tudo salva sozinho enquanto você digita.</span><button class="btn y" value="ok">Pronto</button></footer></form>';
  }
  /* salva sozinho: enquanto digita, ao sair do campo, ao fechar e ao sair da página */
  let saveT = null, pend = null;
  function salvo() {
    const el = dlg.querySelector('.cxsalvo'); if (!el) return;
    el.textContent = 'Salvo ✓'; el.classList.add('on');
    clearTimeout(salvo.t); salvo.t = setTimeout(() => { el.classList.remove('on'); el.textContent = 'Tudo salva sozinho enquanto você digita.'; }, 2400);
  }
  function flush() {
    clearTimeout(saveT); if (!pend) return;
    const p = pend; pend = null; P.salvar(p); salvo();
    if ('vozOrion' in p || 'elevenKey' in p) testeVoz = '';
    if ('claudeKey' in p) teste = '';
    if ('googleClientId' in p || 'microsoftClientId' in p) render();
  }
  dlg.addEventListener('input', ev => {
    const k = ev.target.dataset && ev.target.dataset.k; if (!k) return;
    pend = Object.assign(pend || {}, { [k]: ev.target.value.trim() });
    clearTimeout(saveT); saveT = setTimeout(flush, 350);
  });
  /* ao sair do campo: salva e atualiza os avisos (chave incompleta, voz escolhida) */
  dlg.addEventListener('change', ev => { flush(); const k = ev.target.dataset && ev.target.dataset.k; if (k === 'claudeKey' || k === 'vozOrion') render(); });
  dlg.addEventListener('close', flush);
  window.addEventListener('pagehide', flush);
  dlg.addEventListener('click', async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.con) { ev.preventDefault(); b.disabled = true; try { await P.conectar(b.dataset.con); toast('Conta conectada. A Lia já pode ler sua caixa.'); } catch (e) { toast(erro(e)); } render(); return; }
    if (b.dataset.nivel != null) { ev.preventDefault(); P.salvar({ nivel: b.dataset.nivel }); render(); return; }
    if (b.dataset.voz) { ev.preventDefault(); P.salvar({ vozModo: b.dataset.voz }); testeVoz = ''; render(); return; }
    if (b.dataset.vozid) { ev.preventDefault(); P.salvar({ vozOrion: b.dataset.vozid === P.vozesProntas[0][0] ? '' : b.dataset.vozid }); testeVoz = 'Gerando a voz…'; render(); salvo(); try { testeVoz = vozResultado(await P.testarVoz()); } catch (e) { testeVoz = erro(e); } render(); return; }
    const act = b.dataset.act; if (!act) return;
    ev.preventDefault();
    if (act === 'reconectar') { try { await P.reconectar(); toast('Reconectado.'); } catch (e) { toast(erro(e)); } render(); }
    if (act === 'sair') { await P.sair(); toast('Conta desconectada deste navegador.'); render(); }
    if (act === 'testar-ia') { teste = 'Testando…'; render(); try { await P.testarIA(); teste = 'Funcionando. O ORION já pensa com o Claude.'; } catch (e) { teste = erro(e); } render(); }
    if (act === 'ouvir') { flush(); testeVoz = 'Gerando a voz…'; render(); try { testeVoz = vozResultado(await P.testarVoz()); } catch (e) { testeVoz = erro(e); } render(); }
    if (act === 'instalar' && instalar) { instalar.prompt(); try { await instalar.userChoice; } catch (e) { /* ok */ } instalar = null; render(); }
    if (act === 'apagar') { if (!apagar) { apagar = true; render(); setTimeout(() => { apagar = false; if (dlg.open) render(); }, 5000); return; } P.apagarTudo(); apagar = false; toast('Tudo apagado deste navegador.'); setTimeout(() => location.reload(), 900); }
  });
  function vozResultado(m) {
    if (m && m.reserva) return P.vozMsg[m.code] + ' Tocou a voz Grave no lugar, e o ORION vai usar ela até a sua voz ser liberada.';
    return m === 'realista' ? 'Voz realista funcionando.' : m === 'mudo' ? 'A voz está desligada.' : 'Tocando a voz do navegador (a robótica). Para a voz humana, cole a chave da ElevenLabs.';
  }
  function erro(e) {
    const c = e && e.code;
    if (c === 'chave_cortada') return 'Essa chave está incompleta: tem ' + (e.n || 0) + ' caracteres, e uma chave inteira tem mais de 100 e começa com sk-ant-. A Anthropic só mostra a chave inteira uma vez, na hora em que ela é criada. Clique em Criar chave, gere uma nova e copie na hora.';
    if (P.vozMsg[c]) return P.vozMsg[c];
    if (c === 'erro_voz') return 'A voz realista falhou' + (e.message ? ': ' + e.message : '.');
    return ({ sem_client_google: 'O login do Google ainda não foi configurado neste site.', sem_client_ms: 'O login da Microsoft ainda não foi configurado neste site.', popup_bloqueado: 'O navegador bloqueou a janela de login. Libere pop-ups para este site e tente de novo.', dismissed: 'A janela de login foi fechada antes de terminar.', negado: 'O acesso não foi autorizado. Tente de novo e aceite as permissões pedidas.', chave_invalida: 'A chave da Anthropic foi recusada. Confira se copiou inteira.', codigo_invalido: 'O código de acesso não confere.', sem_chave: 'Falta a chave da Anthropic.', rate_limited: 'Limite de uso atingido agora. Tente em instantes.', rede: 'Sem conexão com a internet agora.', ocupado: 'O Claude está sobrecarregado agora. Tente em instantes.' }[c]) || ('Não deu certo' + (e && e.message ? ': ' + e.message : '.'));
  }
  function toast(t) { const el = $('#toast'); if (!el) return; el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 3600); }
  window.ORION_CONEXOES = { abrir() { apagar = false; teste = ''; render(); if (!dlg.open) dlg.showModal(); }, erro };
  window.addEventListener('orion:conexao', () => { const ae = document.activeElement; if (dlg.open && !(ae && ae.tagName === 'INPUT' && dlg.contains(ae))) render(); });
})();
