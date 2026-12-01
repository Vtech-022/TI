/* ORION · cérebro pelo servidor: só é usado quando o site tem a variável ORION_ANTHROPIC_KEY
   (nome próprio de propósito: o Netlify injeta ANTHROPIC_API_KEY sozinho para o AI Gateway, e isso
   não pode liberar o cérebro para qualquer visitante)
   e a pessoa não colou a própria chave. Repassa a resposta em fluxo, sem guardar nada. */
const MODELOS = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'];
const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
export default async (req) => {
  if (req.method !== 'POST') return json({ error: { message: 'Use POST.' } }, 405);
  const key = (Netlify.env.get('ORION_ANTHROPIC_KEY') || '').trim();
  if (!key) return json({ error: { message: 'Este site não tem chave da Anthropic. Cole a sua em Conexões.' } }, 501);
  const codigo = (Netlify.env.get('ORION_CODIGO') || '').trim();
  if (codigo && req.headers.get('x-orion-codigo') !== codigo) return json({ error: { message: 'Código de acesso do site inválido.' } }, 401);
  let b;
  try { b = await req.json(); } catch (e) { return json({ error: { message: 'Pedido inválido.' } }, 400); }
  const body = {
    model: MODELOS.includes(b.model) ? b.model : 'claude-sonnet-5-5',
    max_tokens: Math.max(1, Math.min(32000, Number(b.max_tokens) || 4000)),
    messages: Array.isArray(b.messages) ? b.messages.slice(-40) : [],
    stream: true,
  };
  if (typeof b.system === 'string') body.system = b.system.slice(0, 20000);
  if (Array.isArray(b.tools)) body.tools = b.tools.filter(t => t && /^web_search_/.test(String(t.type))).map(t => ({ type: t.type, name: 'web_search', max_uses: Math.min(5, Number(t.max_uses) || 3) }));
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') || 'text/event-stream', 'cache-control': 'no-store' } });
};
export const config = { path: '/api/claude' };
