/* ORION · aviões no ar para o Olho de Deus.
   1º tenta a OpenSky (com credenciais OPENSKY_CLIENT_ID/SECRET, se existirem);
   se ela recusar, monta o retrato pelo ADSB.lol, consultando os principais polos aéreos do mundo.
   Devolve sempre no formato "states" da OpenSky. */
const PONTOS = [
  [-23.5, -46.6], [-22.9, -43.2], [-15.8, -47.9], [-12.9, -38.5], [-8.1, -34.9], [-3.1, -60.0], [-30.0, -51.2], [-3.7, -38.5],
  [-34.6, -58.4], [-33.4, -70.6], [-12.0, -77.0], [4.7, -74.1], [10.5, -66.9],
  [19.4, -99.1], [40.7, -74.0], [41.9, -87.6], [34.0, -118.2], [25.8, -80.2], [32.9, -97.0], [47.6, -122.3], [33.7, -84.4], [43.7, -79.4], [39.7, -104.9],
  [51.5, -0.1], [48.9, 2.4], [50.0, 8.6], [40.4, -3.7], [41.9, 12.5], [41.0, 28.9], [55.7, 37.6],
  [25.2, 55.3], [28.6, 77.1], [40.1, 116.6], [31.1, 121.8], [35.6, 139.8], [22.3, 113.9], [1.35, 103.9], [-33.9, 151.2], [-26.1, 28.2], [30.0, 31.2], [37.5, 127.0], [13.7, 100.7],
];
const json = (o, ttl) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60', 'netlify-cdn-cache-control': 'public, s-maxage=' + (ttl || 60) + ', stale-while-revalidate=120' } });
const comTempo = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('tempo')), ms))]);
async function opensky() {
  const headers = { 'user-agent': 'ORION/1.0' };
  const id = process.env.OPENSKY_CLIENT_ID, sec = process.env.OPENSKY_CLIENT_SECRET;
  if (id && sec) {
    const t = await fetch('https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials&client_id=' + encodeURIComponent(id) + '&client_secret=' + encodeURIComponent(sec) });
    if (t.ok) headers.authorization = 'Bearer ' + (await t.json()).access_token;
  }
  const r = await comTempo(fetch('https://opensky-network.org/api/states/all', { headers }), 6000);
  if (!r.ok) throw new Error('opensky ' + r.status);
  const j = await r.json();
  if (!j || !Array.isArray(j.states) || !j.states.length) throw new Error('opensky vazio');
  return j;
}
async function adsb() {
  const res = await Promise.allSettled(PONTOS.map(([la, lo]) => comTempo(fetch('https://api.adsb.lol/v2/lat/' + la + '/lon/' + lo + '/dist/250', { headers: { 'user-agent': 'ORION/1.0' } }).then(r => (r.ok ? r.json() : null)), 7000)));
  const vistos = new Map();
  for (const r of res) {
    if (r.status !== 'fulfilled' || !r.value || !Array.isArray(r.value.ac)) continue;
    for (const a of r.value.ac) {
      if (a.lat == null || a.lon == null || vistos.has(a.hex) || a.alt_baro === 'ground') continue;
      vistos.set(a.hex, [a.hex, String(a.flight || '').trim(), a.r || a.t || '', null, null, a.lon, a.lat, typeof a.alt_baro === 'number' ? a.alt_baro * 0.3048 : null, false, a.gs != null ? a.gs * 0.514444 : null, a.track != null ? a.track : null, null, null, typeof a.alt_geom === 'number' ? a.alt_geom * 0.3048 : null, a.squawk || null, false, 0]);
    }
  }
  if (!vistos.size) throw new Error('adsb vazio');
  return { time: Math.floor(Date.now() / 1000), fonte: 'adsb.lol', states: Array.from(vistos.values()) };
}
export default async () => {
  try { return json(await opensky(), 60); } catch (e) { /* segue para o ADSB.lol */ }
  try { return json(await adsb(), 90); } catch (e) { return new Response('Nenhuma fonte de aviões respondeu agora.', { status: 502 }); }
};
export const config = { path: '/api/avioes' };
