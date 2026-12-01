/* ORION · voz realista pelo servidor (ElevenLabs), só com a variável ELEVENLABS_API_KEY. */
const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const key = (Netlify.env.get('ELEVENLABS_API_KEY') || '').trim();
  if (!key) return json({ error: 'Este site não tem chave da ElevenLabs.' }, 501);
  const codigo = (Netlify.env.get('ORION_CODIGO') || '').trim();
  if (codigo && req.headers.get('x-orion-codigo') !== codigo) return json({ error: 'Código de acesso inválido.' }, 401);
  let b;
  try { b = await req.json(); } catch (e) { return json({ error: 'Pedido inválido.' }, 400); }
  const voice = String(b.voice || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40) || 'nPczCjzI2devNBz1zQrb';
  const model = /^eleven_[a-z0-9_]+$/.test(String(b.model || '')) ? b.model : 'eleven_multilingual_v2';
  const r = await fetch('https://api.elevenlabs.io/v1/text-to-speech/' + voice + '/stream?output_format=mp3_44100_128', {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify({ text: String(b.text || '').slice(0, 2400), model_id: model, voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true } }),
  });
  return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') || 'audio/mpeg', 'cache-control': 'no-store' } });
};
export const config = { path: '/api/voz' };
