/* ORION · o que este site libera para todos (sem revelar chaves). */
export default async () => {
  const env = k => (Netlify.env.get(k) || '').trim();
  return new Response(JSON.stringify({
    googleClientId: env('GOOGLE_CLIENT_ID'),
    microsoftClientId: env('MICROSOFT_CLIENT_ID'),
    ia: !!env('ORION_ANTHROPIC_KEY'),
    voz: !!env('ELEVENLABS_API_KEY'),
    codigo: !!env('ORION_CODIGO'),
  }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
};
export const config = { path: '/api/config' };
