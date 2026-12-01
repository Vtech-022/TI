/* ORION · plataforma independente
   Fora do Claude (Netlify, app instalado no computador), este arquivo cria o mesmo
   window.claude.use(...) que o app espera, ligado a serviços reais da própria pessoa:
   Claude pela API da Anthropic, voz ElevenLabs ou do navegador, microfone do navegador,
   Gmail + Google Agenda ou Outlook + Calendário pela conta dela, e armazenamento local.
   Nada sai deste navegador além das chamadas a esses serviços. */
(function () {
  'use strict';
  if (window.claude && window.claude.use) return; // dentro do Claude: usa a plataforma original
  const ANC = (location.ancestorOrigins && Array.from(location.ancestorOrigins)) || [];
  if (/(^|\.)(claude\.ai|claudeusercontent\.com|anthropic\.com)$/i.test(location.hostname) || ANC.some(o => /claude\.ai|claudeusercontent\.com/i.test(o))) return;
  const W = window;
  const CFG0 = Object.assign({ googleClientId: '', microsoftClientId: '' }, W.ORION_CONFIG || {});

  /* ---------- armazenamento local ---------- */
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ok */ } },
  };
  const AJ = () => LS.get('orion-ajustes', {}) || {};
  let vozErro = ''; const vozFora = {}; /* último motivo da voz realista falhar; vozes recusadas pela ElevenLabs */
  const conta = () => LS.get('orion-conta', null);
  const srv = { ia: false, voz: false, codigo: false, dados: false, googleClientId: '', microsoftClientId: '' };
  const srvReady = fetch('/api/config', { cache: 'no-store' })
    .then(r => (r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null))
    .then(j => { if (j) Object.assign(srv, j, { dados: true }); })
    .catch(() => {});
  const gid = () => AJ().googleClientId || srv.googleClientId || CFG0.googleClientId || '';
  const mid = () => AJ().microsoftClientId || srv.microsoftClientId || CFG0.microsoftClientId || '';

  function estado() {
    const c = conta(), a = AJ();
    return {
      ia: !!(a.claudeKey || srv.ia), iaFonte: a.claudeKey ? 'sua chave' : srv.ia ? 'servidor' : '',
      vozReal: a.vozModo !== 'navegador' && a.vozModo !== 'mudo' && !!(a.elevenKey || srv.voz),
      mic: !!SRC, provedor: c ? c.prov : null, email: c ? c.email || '' : '', nome: c ? c.nome || '' : '',
      tokenOk: c ? (c.prov === 'google' ? !!(gTok && gTok.exp > Date.now()) : true) : false,
      googleOk: !!gid(), microsoftOk: !!mid(), codigo: srv.codigo,
      vozErro, vozReserva: (() => { try { return !!vozFora[vozPedida('rounded')]; } catch (e) { return false; } })(),
    };
  }
  let emitT = null;
  function emit() { clearTimeout(emitT); emitT = setTimeout(() => W.dispatchEvent(new CustomEvent('orion:conexao', { detail: estado() })), 30); }
  function loadScript(src) {
    return new Promise((res, rej) => {
      const old = document.querySelector('script[data-src="' + src + '"]');
      if (old) { if (old.dataset.ok) res(); else { old.addEventListener('load', () => res()); old.addEventListener('error', () => rej({ code: 'rede' })); } return; }
      const s = document.createElement('script'); s.src = src; s.async = true; s.dataset.src = src;
      s.onload = () => { s.dataset.ok = '1'; res(); }; s.onerror = () => rej({ code: 'rede' });
      document.head.appendChild(s);
    });
  }

  /* ---------- cérebro: Claude pela API ---------- */
  const MODELOS = { rapido: 'claude-haiku-5-5', padrao: 'claude-sonnet-5-5', maximo: 'claude-opus-5-5' };
  function modelo(tier) { const a = AJ(); if (a.nivel === 'maximo' && tier === 'padrao') return MODELOS.maximo; return MODELOS[tier] || MODELOS.padrao; }
  async function anthropic(body) {
    const key = String(AJ().claudeKey || '').replace(/\s+/g, '');
    const headers = { 'content-type': 'application/json' };
    let url;
    if (key) { url = 'https://api.anthropic.com/v1/messages'; Object.assign(headers, { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }); }
    else if (srv.ia) { url = '/api/claude'; if (AJ().codigo) headers['x-orion-codigo'] = AJ().codigo; }
    else throw { code: 'sem_chave' };
    let r;
    try { r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) }); }
    catch (e) { throw { code: 'rede', message: String((e && e.message) || e) }; }
    if (!r.ok) {
      let msg = '';
      try { const j = await r.json(); msg = (j.error && (j.error.message || j.error)) || j.message || ''; } catch (e) { /* sem corpo */ }
      const code = r.status === 401 ? (key ? (key.length < 60 || /…|\.\.\./.test(key) || !/^sk-ant-/.test(key) ? 'chave_cortada' : 'chave_invalida') : 'codigo_invalido') : r.status === 403 ? 'sem_acesso' : r.status === 429 ? 'rate_limited' : (r.status === 529 || r.status === 503) ? 'ocupado' : r.status === 400 ? 'bad_request' : 'erro_ia';
      throw { code, message: String(msg).slice(0, 240), status: r.status, n: key.length };
    }
    return r;
  }
  function toMessages(input) {
    const ms = typeof input === 'string' ? [{ role: 'user', content: input }] : (input || []).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content == null ? '' : m.content) }));
    const out = [];
    for (const m of ms) {
      if (!m.content.trim()) continue;
      const last = out[out.length - 1];
      if (last && last.role === m.role) last.content += '\n\n' + m.content; else out.push({ role: m.role, content: m.content });
    }
    if (!out.length || out[0].role !== 'user') out.unshift({ role: 'user', content: '(início da conversa)' });
    if (out[out.length - 1].role !== 'user') out.push({ role: 'user', content: 'Continue.' });
    return out;
  }
  async function readSSE(r, onEvent) {
    const rd = r.body.getReader(), dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
        const data = chunk.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('');
        if (data && data !== '[DONE]') { try { onEvent(JSON.parse(data)); } catch (e) { /* linha parcial */ } }
      }
    }
  }
  /* sempre em fluxo: a resposta começa a chegar na hora, inclusive pela função do Netlify */
  async function stream(body, onText) {
    body.stream = true;
    const r = await anthropic(body);
    const blocks = []; let text = '', err = null;
    await readSSE(r, ev => {
      if (ev.type === 'content_block_start') blocks[ev.index] = Object.assign({}, ev.content_block, ev.content_block.type === 'text' ? { text: '', citations: [] } : {});
      else if (ev.type === 'content_block_delta' && ev.delta) {
        const b = blocks[ev.index] || (blocks[ev.index] = { type: 'text', text: '', citations: [] });
        if (ev.delta.type === 'text_delta') { b.text = (b.text || '') + ev.delta.text; text += ev.delta.text; if (onText) { try { onText({ text }); } catch (e) { /* ok */ } } }
        else if (ev.delta.type === 'citations_delta' && ev.delta.citation) (b.citations || (b.citations = [])).push(ev.delta.citation);
      } else if (ev.type === 'error') err = ev.error || {};
    });
    if (err && !text) throw { code: err.type === 'overloaded_error' ? 'ocupado' : err.type === 'rate_limit_error' ? 'rate_limited' : 'erro_ia', message: err.message };
    return { text, blocks: blocks.filter(Boolean) };
  }
  async function sample(input, opts) {
    opts = opts || {};
    const tier = opts.modelTier === 'quick' ? 'rapido' : 'padrao';
    const body = { model: modelo(tier), max_tokens: opts.maxTokens || (tier === 'rapido' ? 4000 : 16000), messages: toMessages(input) };
    if (opts.system) body.system = opts.system;
    const r = await stream(body, opts.onText);
    return { text: r.text };
  }
  function parseJSON(t) {
    const s = String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try { return JSON.parse(s); } catch (e) { /* tenta recortar */ }
    const a = s.search(/[[{]/), b = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
    if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { /* segue */ } }
    throw { code: 'bad_json' };
  }
  sample.json = async (input, opts) => parseJSON((await sample(input, Object.assign({}, opts, { system: 'Responda somente com JSON válido, sem nenhum texto fora do JSON e sem cercas de código.' }))).text);

  async function webSearch(q) {
    const body = {
      model: modelo('padrao'), max_tokens: 3000,
      messages: [{ role: 'user', content: 'Pesquise na internet agora e traga os fatos mais recentes e relevantes sobre: ' + q + '\nResponda em português com um resumo factual, com datas e números quando houver. Não invente nada que as fontes não digam.' }],
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 4 }],
    };
    const j = { content: (await stream(body)).blocks };
    const parts = [], fontes = [];
    for (const c of j.content || []) {
      if (c.type === 'text') { parts.push(c.text); for (const ci of c.citations || []) if (ci.url) fontes.push((ci.title || ci.url) + ' — ' + ci.url); }
      if (c.type === 'web_search_tool_result' && Array.isArray(c.content)) for (const x of c.content) if (x.url) fontes.push((x.title || x.url) + ' — ' + x.url + (x.page_age ? ' (' + x.page_age + ')' : ''));
    }
    const txt = parts.join('').trim();
    if (!txt && !fontes.length) throw { code: 'sem_resultado' };
    return txt + (fontes.length ? '\n\nFONTES:\n' + [...new Set(fontes)].slice(0, 12).join('\n') : '');
  }

  /* ---------- Google: Gmail + Agenda ---------- */
  const GSCOPES = 'openid email profile https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/calendar.readonly';
  let gTok = LS.get('orion-g-tok', null);
  async function googleLogin(force) {
    await srvReady;
    if (!gid()) throw { code: 'sem_client_google' };
    await loadScript('https://accounts.google.com/gsi/client');
    const c0 = conta();
    return new Promise((res, rej) => {
      const tc = W.google.accounts.oauth2.initTokenClient({
        client_id: gid(), scope: GSCOPES, hint: c0 && c0.prov === 'google' ? c0.email : undefined,
        callback: async resp => {
          if (!resp || resp.error) { rej({ code: resp && resp.error === 'access_denied' ? 'negado' : 'needs_reauth', message: resp && resp.error_description }); return; }
          gTok = { t: resp.access_token, exp: Date.now() + (Number(resp.expires_in || 3600) - 90) * 1000 };
          LS.set('orion-g-tok', gTok);
          let info = {};
          try { info = await (await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + gTok.t } })).json(); } catch (e) { /* segue sem nome */ }
          LS.set('orion-conta', { prov: 'google', email: info.email || (c0 && c0.email) || '', nome: info.name || (c0 && c0.nome) || '' });
          emit(); res(gTok.t);
        },
        error_callback: e => rej({ code: e && e.type === 'popup_closed' ? 'dismissed' : 'popup_bloqueado' }),
      });
      tc.requestAccessToken({ prompt: force ? 'consent' : '' });
    });
  }
  function gToken() { if (gTok && gTok.exp > Date.now()) return gTok.t; throw { code: 'needs_reauth' }; }
  async function gfetch(url, opt) {
    const t = gToken();
    const o = Object.assign({}, opt || {});
    o.headers = Object.assign({ Authorization: 'Bearer ' + t }, o.headers || {});
    const r = await fetch(url, o);
    if (r.status === 401) { gTok = null; LS.del('orion-g-tok'); emit(); throw { code: 'needs_reauth' }; }
    if (r.status === 403) { let m = ''; try { m = (await r.json()).error.message; } catch (e) { /* ok */ } throw { code: 'sem_permissao', message: m }; }
    if (r.status === 429) throw { code: 'rate_limited' };
    if (!r.ok) throw { code: 'erro_conector', message: 'HTTP ' + r.status };
    return r.status === 204 ? {} : r.json();
  }
  const GM = 'https://gmail.googleapis.com/gmail/v1/users/me/';
  async function pool(items, n, fn) {
    const out = new Array(items.length); let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = null; } } }));
    return out;
  }
  function hdr(m, name) { const h = ((m.payload || {}).headers || []).find(x => x.name.toLowerCase() === name.toLowerCase()); return h ? h.value : ''; }
  function addr(s) { s = String(s || ''); const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/); return m ? { name: m[1].trim(), email: m[2].trim() } : { name: '', email: s.trim() }; }
  function b64dec(s) {
    try { const bin = atob(String(s || '').replace(/-/g, '+').replace(/_/g, '/')); const bytes = Uint8Array.from(bin, c => c.charCodeAt(0)); return new TextDecoder('utf-8').decode(bytes); } catch (e) { return ''; }
  }
  function b64enc(str) { const bytes = new TextEncoder().encode(str); let bin = ''; bytes.forEach(b => { bin += String.fromCharCode(b); }); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function textOf(p) {
    if (!p) return '';
    if (p.mimeType === 'text/plain' && p.body && p.body.data) return b64dec(p.body.data);
    let html = '';
    for (const c of p.parts || []) { const t = textOf(c); if (t && c.mimeType !== 'text/html') return t; if (c.mimeType === 'text/html' && c.body && c.body.data) html = b64dec(c.body.data); }
    if (!html && p.mimeType === 'text/html' && p.body && p.body.data) html = b64dec(p.body.data);
    if (html) { const d = new DOMParser().parseFromString(html, 'text/html'); return (d.body && d.body.innerText) || d.documentElement.textContent || ''; }
    return '';
  }
  const GMAIL = {
    async search_threads(a) {
      const r = await gfetch(GM + 'threads?maxResults=' + Math.min(100, a.pageSize || 20) + '&q=' + encodeURIComponent(a.query || ''));
      const list = r.threads || [];
      if (a.view === 'THREAD_VIEW_IDS_ONLY') return { threads: list.map(t => ({ id: t.id })), resultCountEstimate: r.resultSizeEstimate };
      const full = await pool(list, 8, t => gfetch(GM + 'threads/' + t.id + '?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date'));
      return {
        resultCountEstimate: r.resultSizeEstimate,
        threads: full.filter(Boolean).map(th => {
          const ms = th.messages || [];
          const pick = ms.slice().reverse().find(m => !(m.labelIds || []).includes('SENT')) || ms[ms.length - 1] || {};
          const f = addr(hdr(pick, 'From'));
          const labels = Array.from(new Set(ms.flatMap(m => m.labelIds || [])));
          return { id: th.id, messageCount: ms.length, viewUrl: 'https://mail.google.com/mail/u/0/#inbox/' + th.id, messages: [{ id: pick.id, sender: f.email, subject: hdr(pick, 'Subject'), snippet: pick.snippet || '', date: new Date(Number(pick.internalDate) || Date.now()).toISOString(), labelIds: labels, addressDisplayNames: [{ emailAddress: f.email, displayName: f.name }] }] };
        }),
      };
    },
    async get_thread(a) {
      const th = await gfetch(GM + 'threads/' + encodeURIComponent(a.threadId) + '?format=full');
      return { messages: (th.messages || []).map(m => ({ id: m.id, sender: hdr(m, 'From'), date: new Date(Number(m.internalDate) || Date.now()).toISOString(), plaintextBody: textOf(m.payload).replace(/\n{3,}/g, '\n\n').trim(), snippet: m.snippet || '' })) };
    },
    async create_draft(a) {
      let threadId = '', inReply = '', refs = '';
      if (a.replyToMessageId) {
        try { const m = await gfetch(GM + 'messages/' + encodeURIComponent(a.replyToMessageId) + '?format=metadata&metadataHeaders=Message-ID&metadataHeaders=References'); threadId = m.threadId; inReply = hdr(m, 'Message-ID'); refs = hdr(m, 'References'); } catch (e) { /* vira e-mail novo */ }
      }
      const head = ['To: ' + (a.to || []).join(', '), 'Subject: =?UTF-8?B?' + btoa(String.fromCharCode.apply(null, Array.from(new TextEncoder().encode(a.subject || '')))) + '?=', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: 8bit'];
      if (inReply) head.push('In-Reply-To: ' + inReply, 'References: ' + (refs ? refs + ' ' : '') + inReply);
      const raw = b64enc(head.join('\r\n') + '\r\n\r\n' + (a.body || ''));
      const d = await gfetch(GM + 'drafts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: threadId ? { raw, threadId } : { raw } }) });
      return { id: d.id, viewUrl: 'https://mail.google.com/mail/u/0/#drafts' };
    },
    async list_events(a) {
      const p = new URLSearchParams({ timeMin: new Date(a.startTime).toISOString(), timeMax: new Date(a.endTime).toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: String(a.pageSize || 30) });
      const r = await gfetch('https://www.googleapis.com/calendar/v3/calendars/primary/events?' + p);
      return { events: r.items || [] };
    },
  };

  /* ---------- Microsoft: Outlook + Calendário ---------- */
  const MSCOPES = ['User.Read', 'Mail.ReadWrite', 'Calendars.Read'];
  let msalApp = null;
  async function msal0() {
    await srvReady;
    if (!mid()) throw { code: 'sem_client_ms' };
    if (msalApp) return msalApp;
    await loadScript('vendor/msal-browser.min.js');
    msalApp = new W.msal.PublicClientApplication({ auth: { clientId: mid(), authority: 'https://login.microsoftonline.com/common', redirectUri: location.origin + '/auth.html' }, cache: { cacheLocation: 'localStorage' } });
    if (msalApp.initialize) await msalApp.initialize();
    return msalApp;
  }
  async function msLogin() {
    const a = await msal0();
    let r;
    try { r = await a.loginPopup({ scopes: MSCOPES, prompt: 'select_account' }); }
    catch (e) { throw { code: /popup_window_error|BrowserAuthError: popup/.test(String(e)) ? 'popup_bloqueado' : /user_cancelled/.test(String(e)) ? 'dismissed' : 'negado', message: String(e && e.message || e).slice(0, 200) }; }
    a.setActiveAccount(r.account);
    LS.set('orion-conta', { prov: 'microsoft', email: r.account.username, nome: r.account.name || '' });
    emit();
  }
  async function msToken() {
    const a = await msal0();
    const acc = a.getActiveAccount() || a.getAllAccounts()[0];
    if (!acc) throw { code: 'needs_reauth' };
    try { return (await a.acquireTokenSilent({ scopes: MSCOPES, account: acc })).accessToken; }
    catch (e) { throw { code: 'needs_reauth' }; }
  }
  async function gr(path, opt) {
    const t = await msToken();
    const o = Object.assign({}, opt || {});
    o.headers = Object.assign({ Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, o.headers || {});
    const r = await fetch(/^https:/.test(path) ? path : 'https://graph.microsoft.com/v1.0' + path, o);
    if (r.status === 401) { emit(); throw { code: 'needs_reauth' }; }
    if (r.status === 403) { let m = ''; try { m = (await r.json()).error.message; } catch (e) { /* ok */ } throw { code: 'sem_permissao', message: m }; }
    if (r.status === 429) throw { code: 'rate_limited' };
    if (!r.ok) throw { code: 'erro_conector', message: 'HTTP ' + r.status };
    return r.status === 202 || r.status === 204 ? {} : r.json();
  }
  function qOutlook(q) {
    q = String(q || '');
    const days = +(q.match(/newer_than:(\d+)d/) || [])[1] || 0;
    const f = ['receivedDateTime ge ' + (days ? new Date(Date.now() - days * 864e5).toISOString() : '2000-01-01T00:00:00Z')];
    if (/is:unread/.test(q)) f.push('isRead eq false');
    if (/is:important/.test(q)) f.push("importance eq 'high'");
    if (/\(category:promotions OR category:social\)/.test(q)) f.push("inferenceClassification eq 'other'");
    else if (/-category:promotions/.test(q)) f.push("inferenceClassification eq 'focused'");
    return { folder: /in:sent/.test(q) ? 'sentitems' : 'inbox', filter: f.join(' and ') };
  }
  const OUTLOOK = {
    async search_threads(a) {
      const o = qOutlook(a.query);
      const top = Math.min(100, (a.pageSize || 20) * (a.view === 'THREAD_VIEW_IDS_ONLY' ? 1 : 2));
      const sel = 'id,conversationId,subject,from,bodyPreview,receivedDateTime,isRead,importance,webLink';
      const r = await gr('/me/mailFolders/' + o.folder + '/messages?$count=true&$top=' + top + '&$orderby=receivedDateTime desc&$filter=' + encodeURIComponent(o.filter) + '&$select=' + sel, { headers: { ConsistencyLevel: 'eventual' } });
      const by = new Map();
      for (const m of r.value || []) { const k = m.conversationId || m.id; const t = by.get(k); if (!t) by.set(k, { m, n: 1, unread: !m.isRead, imp: m.importance === 'high' }); else { t.n++; if (!m.isRead) t.unread = true; if (m.importance === 'high') t.imp = true; } }
      const th = Array.from(by.entries()).slice(0, a.pageSize || 20);
      if (a.view === 'THREAD_VIEW_IDS_ONLY') return { threads: th.map(([k]) => ({ id: k })), resultCountEstimate: r['@odata.count'] };
      return {
        resultCountEstimate: r['@odata.count'],
        threads: th.map(([k, t]) => {
          const m = t.m, f = (m.from || {}).emailAddress || {};
          const lb = []; if (t.unread) lb.push('UNREAD'); if (t.imp) lb.push('IMPORTANT');
          return { id: k, messageCount: t.n, viewUrl: m.webLink, messages: [{ id: m.id, sender: f.address || '', subject: m.subject || '', snippet: m.bodyPreview || '', date: m.receivedDateTime, labelIds: lb, addressDisplayNames: [{ emailAddress: f.address || '', displayName: f.name || '' }] }] };
        }),
      };
    },
    async get_thread(a) {
      const r = await gr("/me/messages?$top=15&$filter=conversationId eq '" + String(a.threadId).replace(/'/g, "''") + "'&$select=from,receivedDateTime,body,bodyPreview", { headers: { Prefer: 'outlook.body-content-type="text"' } });
      const ms = (r.value || []).sort((x, y) => new Date(x.receivedDateTime) - new Date(y.receivedDateTime));
      return { messages: ms.map(m => { const f = (m.from || {}).emailAddress || {}; return { id: m.id, sender: (f.name ? f.name + ' <' + f.address + '>' : f.address || ''), date: m.receivedDateTime, plaintextBody: ((m.body || {}).content || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim(), snippet: m.bodyPreview || '' }; }) };
    },
    async create_draft(a) {
      if (a.replyToMessageId) {
        const d = await gr('/me/messages/' + encodeURIComponent(a.replyToMessageId) + '/createReply', { method: 'POST', body: JSON.stringify({ comment: a.body || '' }) });
        return { id: d.id, viewUrl: d.webLink || 'https://outlook.office.com/mail/drafts' };
      }
      const d = await gr('/me/messages', { method: 'POST', body: JSON.stringify({ subject: a.subject || '', body: { contentType: 'Text', content: a.body || '' }, toRecipients: (a.to || []).map(x => ({ emailAddress: { address: x } })) }) });
      return { id: d.id, viewUrl: d.webLink || 'https://outlook.office.com/mail/drafts' };
    },
    async list_events(a) {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const p = new URLSearchParams({ startDateTime: new Date(a.startTime).toISOString(), endDateTime: new Date(a.endTime).toISOString(), $orderby: 'start/dateTime', $top: String(a.pageSize || 30), $select: 'subject,start,end,location,webLink,isCancelled,isAllDay' });
      const r = await gr('/me/calendarView?' + p, { headers: { Prefer: 'outlook.timezone="' + tz + '"' } });
      return { events: (r.value || []).map(e => ({ summary: e.subject, start: e.isAllDay ? { date: (e.start.dateTime || '').slice(0, 10) } : { dateTime: e.start.dateTime }, end: e.isAllDay ? { date: (e.end.dateTime || '').slice(0, 10) } : { dateTime: e.end.dateTime }, location: (e.location || {}).displayName || '', htmlLink: e.webLink, status: e.isCancelled ? 'cancelled' : 'confirmed' })) };
    },
  };

  /* ---------- ponte no formato dos conectores ---------- */
  const mcp = {
    async callTool(server, tool, args) {
      args = args || {};
      if (server === 'Parallel Search' && tool === 'web_search') return { payload: await webSearch(args.objective || args.query || (args.search_queries || []).join(' ')) };
      const c = conta();
      if (!c) throw { code: 'sem_conta' };
      const P = c.prov === 'microsoft' ? OUTLOOK : GMAIL;
      if ((server === 'Gmail' && P[tool]) || (server === 'Google Calendar' && tool === 'list_events')) return { payload: await P[tool](args) };
      throw { code: 'server_not_connected' };
    },
    async listTools() {
      const e = estado(), mail = !!e.provedor;
      return { servers: [
        { server: 'Gmail', authStatus: mail && e.tokenOk ? 'ok' : mail ? 'needs_reauth' : 'none', tools: mail ? ['search_threads', 'get_thread', 'create_draft'] : [] },
        { server: 'Google Calendar', authStatus: mail && e.tokenOk ? 'ok' : mail ? 'needs_reauth' : 'none', tools: mail ? ['list_events'] : [] },
        { server: 'Parallel Search', authStatus: 'ok', tools: e.ia ? ['web_search'] : [] },
      ] };
    },
  };

  /* ---------- voz ---------- */
  const EL_VOZES = { rounded: 'nPczCjzI2devNBz1zQrb', glassy: 'onwK4e9ZLuTAKqWW03F9', buttery: 'XrExE9yKIg1WjnnlVkGX', airy: 'EXAVITQu4vr4xnSDxMaL' };
  const MASC = /antonio|donato|fabio|f[áa]bio|julio|j[úu]lio|humberto|daniel|nicolau|valerio|val[ée]rio|macerio|leandro|ricardo|felipe/i;
  function vozNavegador(style) {
    const vs = (W.speechSynthesis && W.speechSynthesis.getVoices() || []).filter(v => /^pt(-|_)?BR/i.test(v.lang) || /portugu[eê]s do brasil|brazil/i.test(v.name));
    if (!vs.length) return null;
    const male = style === 'rounded' || style === 'glassy';
    const score = v => (/natural|online|neural/i.test(v.name) ? 4 : 0) + (male === MASC.test(v.name) ? 2 : 0) + (/google/i.test(v.name) ? 1 : 0);
    return vs.slice().sort((a, b) => score(b) - score(a))[0];
  }
  let vozAviso = false;
  const textoErroVoz = e => VOZ_MSG[e && e.code] || ('A voz realista falhou' + (e && e.message ? ': ' + e.message : '.'));
  /* aceita o ID puro ou qualquer link da ElevenLabs (elevenlabs.io/voices/ID, ?voiceId=ID, …) */
  function vozId(v) { let id = '', m; const re = /(?:^|[^A-Za-z0-9])([A-Za-z0-9]{20})(?=$|[^A-Za-z0-9])/g; while ((m = re.exec(String(v || '')))) id = m[1]; return id; }
  const VOZ_MSG = {
    chave_voz: 'A chave da ElevenLabs foi recusada. Copie de novo a chave inteira (começa com sk_).',
    permissao_voz: 'A chave da ElevenLabs não tem permissão de voz. Na ElevenLabs, em API Keys, edite a chave e libere “Text to Speech”.',
    voz_paga: 'Essa voz é da Biblioteca da ElevenLabs, e a ElevenLabs só libera vozes da Biblioteca para outros apps (como o ORION) nos planos pagos. No plano grátis, escolha uma das vozes prontas.',
    voz_nao_achada: 'Não achei essa voz na ElevenLabs. Confira o link ou o ID colado.',
    cota_voz: 'Os créditos de voz da ElevenLabs acabaram neste mês.',
    voz_bloqueada: 'A ElevenLabs travou o plano grátis desta conta por “atividade incomum” (costuma acontecer com VPN ou proxy).',
    ocupado_voz: 'A ElevenLabs está ocupada agora. Tente em instantes.',
  };
  async function erroVoz(r) {
    let d = {};
    try { const j = await r.json(); d = (j && (j.detail || j)) || {}; if (typeof d === 'string') d = { message: d }; } catch (e) { /* sem corpo */ }
    const c = String(d.code || d.status || ''), m = String(d.message || d.error || ''), t = c + ' ' + m;
    const code = /unusual/i.test(t) ? 'voz_bloqueada'
      : /quota|credits_?exceeded/i.test(t) ? 'cota_voz'
      : /invalid_api_key|needs_authorization|api key is invalid/i.test(t) ? 'chave_voz'
      : /permission/i.test(t) ? 'permissao_voz'
      : r.status === 402 || /payment|paid|free|subscription|upgrade|plan/i.test(t) ? 'voz_paga'
      : r.status === 404 || /voice_not_found|not found|does not exist/i.test(t) ? 'voz_nao_achada'
      : r.status === 429 ? 'ocupado_voz' : 'erro_voz';
    return { code, status: r.status, message: m.slice(0, 200) };
  }
  /* voz do ORION: a escolhida pela pessoa, senão a Elvis; se a ElevenLabs recusar (plano grátis), cai para a Grave, que é humana também */
  const VOZ_ORION = 'zNEsdgTUa3ndwKry8Xcq';
  let reservaAviso = false;
  const vozPedida = style => style === 'rounded' ? (vozId(AJ().vozOrion) || VOZ_ORION) : ((AJ().vozes || {})[style] || EL_VOZES[style] || EL_VOZES.rounded);
  async function falaEleven(text, style, semReserva) {
    const pedida = vozPedida(style), reserva = style === 'rounded' ? EL_VOZES.rounded : null;
    const usar = !semReserva && reserva && vozFora[pedida] ? reserva : pedida;
    try { return await geraEleven(text, usar); }
    catch (e) {
      if (semReserva || !reserva || usar === reserva || (e.code !== 'voz_paga' && e.code !== 'voz_nao_achada')) throw e;
      vozFora[pedida] = e.code;
      if (!reservaAviso) { reservaAviso = true; W.dispatchEvent(new CustomEvent('orion:aviso', { detail: VOZ_MSG[e.code] + ' Por enquanto o ORION fala com a voz Grave.' })); }
      return geraEleven(text, reserva);
    }
  }
  async function geraEleven(text, voice) {
    const a = AJ();
    const body = JSON.stringify({ text: text.slice(0, 2400), model_id: a.vozModelo || 'eleven_multilingual_v2', voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true } });
    let r;
    if (a.elevenKey) r = await fetch('https://api.elevenlabs.io/v1/text-to-speech/' + encodeURIComponent(voice) + '?output_format=mp3_44100_128', { method: 'POST', headers: { 'xi-api-key': String(a.elevenKey).replace(/\s+/g, ''), 'Content-Type': 'application/json', Accept: 'audio/mpeg' }, body });
    else r = await fetch('/api/voz', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, a.codigo ? { 'x-orion-codigo': a.codigo } : {}), body: JSON.stringify({ text: text.slice(0, 2400), voice, model: a.vozModelo || 'eleven_multilingual_v2' }) });
    if (!r.ok) throw await erroVoz(r);
    return URL.createObjectURL(await r.blob());
  }
  const tts = (function () {
    const q = []; const cbs = [];
    let playing = null, audio = null;
    const st = () => cbs.forEach(f => { try { f(); } catch (e) { /* ok */ } });
    function playUrl(url) { return new Promise(res => { audio = new Audio(url); audio.onended = audio.onerror = () => { URL.revokeObjectURL(url); res(); }; audio.play().catch(() => res()); }); }
    function speakBrowser(text, style) {
      return new Promise(res => {
        if (!W.speechSynthesis) return res();
        const u = new SpeechSynthesisUtterance(text); u.lang = 'pt-BR';
        const v = vozNavegador(style); if (v) u.voice = v;
        u.rate = 1.03; u.pitch = style === 'rounded' ? 0.88 : style === 'glassy' ? 0.96 : 1.06;
        u.onend = u.onerror = () => res();
        W.speechSynthesis.speak(u);
      });
    }
    async function pump() {
      if (playing || !q.length) return;
      const it = q.shift(); playing = it; st();
      try { if (it.url) await playUrl(it.url); else await speakBrowser(it.text, it.voice); } finally { playing = null; audio = null; st(); pump(); }
    }
    return {
      active: () => !!playing || q.length > 0,
      onState: f => { cbs.push(f); },
      async add(text, o) {
        const a = AJ();
        if (a.vozModo === 'mudo') return;
        const it = { text: String(text || ''), voice: (o && o.voice) || 'rounded' };
        if (o && o.url) it.url = o.url;
        else if (estado().vozReal) {
          try { it.url = await falaEleven(it.text, it.voice); if (vozErro) { vozErro = ''; emit(); } }
          catch (e) { vozErro = textoErroVoz(e); emit(); if (!vozAviso) { vozAviso = true; W.dispatchEvent(new CustomEvent('orion:aviso', { detail: (VOZ_MSG[e.code] || 'A voz realista falhou agora.') + ' Usando a voz do navegador.' })); } }
        }
        q.push(it); pump();
      },
      async stop() { q.length = 0; if (audio) { try { audio.pause(); } catch (e) { /* ok */ } } if (W.speechSynthesis) W.speechSynthesis.cancel(); playing = null; st(); },
    };
  })();
  if (W.speechSynthesis) { W.speechSynthesis.getVoices(); W.speechSynthesis.onvoiceschanged = () => W.speechSynthesis.getVoices(); }

  /* ---------- microfone (ditado do navegador) ---------- */
  const SRC = W.SpeechRecognition || W.webkitSpeechRecognition;
  const dict = SRC ? (function () {
    let rec = null, on = false, lastErr = '';
    const Pc = [], Fc = [], Sc = [];
    const S = (state, reason) => Sc.forEach(f => { try { f({ state, reason }); } catch (e) { /* ok */ } });
    return {
      active: () => on,
      onPartial: f => { Pc.push(f); }, onFinal: f => { Fc.push(f); }, onState: f => { Sc.push(f); },
      start() {
        return new Promise((res, rej) => {
          if (on) { res(); return; }
          rec = new SRC(); rec.lang = 'pt-BR'; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
          let started = false; lastErr = '';
          rec.onstart = () => { on = true; started = true; S('listening'); res(); };
          rec.onresult = e => {
            let interim = '';
            for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) { const t = x[0].transcript.trim(); if (t) Fc.forEach(f => f({ text: ' ' + t })); } else interim += x[0].transcript; }
            if (interim.trim()) Pc.forEach(f => f({ text: interim.trim() }));
          };
          rec.onerror = ev => { lastErr = ev.error; if (!started) rej({ code: ev.error === 'not-allowed' || ev.error === 'service-not-allowed' ? 'not_granted' : 'unavailable' }); };
          rec.onend = () => { on = false; rec = null; S('idle', lastErr === 'no-speech' ? 'silence' : document.hidden ? 'hidden' : 'ended'); };
          S('starting');
          try { rec.start(); } catch (e) { S('idle', 'error'); rej({ code: 'unavailable' }); }
        });
      },
      stop() { if (rec) { try { rec.stop(); } catch (e) { /* ok */ } } return Promise.resolve(); },
    };
  })() : null;

  /* ---------- banco local, usuário e downloads ---------- */
  const PFX = 'orion-db:';
  function prune() {
    const ents = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(PFX)) { const d = LS.get(k, null); if (d && d.tipo === 'entrega') ents.push([k, d.ts || 0]); } }
    ents.sort((a, b) => a[1] - b[1]).slice(0, Math.max(5, Math.ceil(ents.length / 3))).forEach(([k]) => LS.del(k));
  }
  const db = {
    doc(path) {
      const k = PFX + path;
      return { async get() { const v = LS.get(k, null); return { exists: v != null, data: () => v }; }, async set(o) { if (!LS.set(k, o)) { prune(); if (!LS.set(k, o)) throw { code: 'quota' }; } } };
    },
    collection(path) {
      const pre = PFX + path + '/';
      return {
        doc: id => db.doc(path + '/' + id),
        where(f, op, v) {
          return { async get() { const docs = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(pre)) { const d = LS.get(k, null); if (d && (op !== '==' || d[f] === v)) docs.push({ id: k.slice(pre.length), data: () => d }); } } return { docs }; } };
        },
      };
    },
  };
  const user = { async id() { return 'local'; }, async name() { const c = conta(); return c ? c.nome : ''; } };
  const downloads = {
    async save(o) {
      const b = o.data instanceof Blob ? o.data : new Blob([o.data], { type: o.mimeType || 'text/plain;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = o.filename || 'arquivo';
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    },
  };

  /* ---------- dados públicos do globo ---------- */
  async function dados(f, params) {
    await srvReady;
    const qs = new URLSearchParams(Object.assign({ f }, params || {})).toString();
    if (srv.dados) {
      const r = await fetch('/api/dados?' + qs);
      if (r.ok) return r.text();
      if (r.status !== 404) throw { code: 'erro_dados', status: r.status };
    }
    const u = W.ORION_FONTES && W.ORION_FONTES.direto(f, params || {});
    if (!u) throw { code: 'sem_fonte' };
    const r = await fetch(u.url, u.opt || {});
    if (!r.ok) throw { code: 'erro_dados', status: r.status };
    return r.text();
  }

  /* ---------- API pública da plataforma ---------- */
  const API = W.ORION_PLATFORM = {
    estado, ajustes: AJ, ready: srvReady,
    salvar(patch) { if (patch && ('elevenKey' in patch || 'vozOrion' in patch || 'vozModo' in patch)) { vozAviso = false; reservaAviso = false; if ('elevenKey' in patch) for (const k in vozFora) delete vozFora[k]; } const a = Object.assign(AJ(), patch); for (const k in a) if (a[k] === '' || a[k] == null) delete a[k]; LS.set('orion-ajustes', a); emit(); return a; },
    async conectar(prov) { if (prov === 'microsoft') await msLogin(); else await googleLogin(); },
    async reconectar() { const c = conta(); if (!c) return; if (c.prov === 'microsoft') await msLogin(); else await googleLogin(); },
    async sair() {
      const c = conta();
      if (c && c.prov === 'google' && gTok && W.google && W.google.accounts) { try { W.google.accounts.oauth2.revoke(gTok.t, () => {}); } catch (e) { /* ok */ } }
      if (c && c.prov === 'microsoft' && msalApp) { try { const acc = msalApp.getActiveAccount(); if (acc) await msalApp.logoutPopup({ account: acc }); } catch (e) { /* ok */ } }
      gTok = null; LS.del('orion-g-tok'); LS.del('orion-conta'); emit();
    },
    apagarTudo() { const ks = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && (k.startsWith('orion') || k.startsWith('msal'))) ks.push(k); } ks.forEach(k => LS.del(k)); gTok = null; emit(); },
    mailName() { const c = conta(); return c && c.prov === 'microsoft' ? 'Outlook' : 'Gmail'; },
    async testarIA() { const r = await sample('Responda apenas: ok', { modelTier: 'quick', maxTokens: 10 }); return r.text; },
    async testarVoz() {
      await tts.stop(); vozAviso = false; vozErro = '';
      const t = 'Olá. Eu sou o ORION. É assim que eu soo.';
      if (AJ().vozModo === 'mudo') return 'mudo';
      if (estado().vozReal) {
        try { const url = await falaEleven(t, 'rounded', true); await tts.add(t, { voice: 'rounded', url }); return 'realista'; }
        catch (e) {
          if (e.code !== 'voz_paga' && e.code !== 'voz_nao_achada') { vozErro = textoErroVoz(e); emit(); throw e; }
          vozFora[vozPedida('rounded')] = e.code; reservaAviso = true;
          const url = await falaEleven(t, 'rounded'); await tts.add(t, { voice: 'rounded', url });
          return { reserva: true, code: e.code };
        }
      }
      await tts.add(t, { voice: 'rounded' }); return 'navegador';
    },
    vozId, vozMsg: VOZ_MSG,
    vozesProntas: [[VOZ_ORION, 'Elvis'], ['nPczCjzI2devNBz1zQrb', 'Grave'], ['JBFqnCBsd6RMkjVDRZzb', 'Narrador'], ['onwK4e9ZLuTAKqWW03F9', 'Sério'], ['TX3LPaxmHKxFdv7VOQHJ', 'Jovem']],
    dados,
  };
  /* renova o acesso do Google aproveitando um toque da pessoa (o navegador só abre a janela num toque) */
  let lastRenew = 0;
  document.addEventListener('pointerdown', () => {
    const c = conta();
    if (!c || c.prov !== 'google' || !gid()) return;
    if (gTok && gTok.exp > Date.now() + 5 * 60e3) return;
    if (Date.now() - lastRenew < 10 * 60e3) return;
    lastRenew = Date.now();
    googleLogin().catch(() => {});
  }, true);

  W.claude = {
    standalone: true,
    async use(n) {
      await srvReady;
      const e = estado();
      switch (n) {
        case 'sample': return e.ia ? sample : null;
        case 'tts': return tts;
        case 'dictation': return dict;
        case 'mcp': return (e.provedor || e.ia) ? mcp : null;
        case 'db': return db;
        case 'user': return user;
        case 'downloads': return downloads;
        default: return null;
      }
    },
  };
})();
