/* ORION · dados públicos do Olho de Deus.
   Só busca as fontes desta lista (não é um proxy aberto) e guarda uma cópia curta
   na CDN do Netlify para não sobrecarregar ninguém. */
const num = (v, a, b, d) => { v = parseFloat(v); return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
const lista = (v, a, b) => String(v || '').split(',').slice(0, 400).map(x => num(x, a, b, 0)).join(',');
const enc = encodeURIComponent;
const FONTES = {
  terremotos: { ttl: 300, url: () => 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson' },
  queimadas: { ttl: 1800, url: p => 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/csv/MODIS_C6_1_' + (p.get('r') === 'mundo' ? 'Global' : 'South_America') + '_24h.csv' },
  gdacs: { ttl: 900, url: () => 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC;FL;VO;DR&alertlevel=Green;Orange;Red' },
  satelites: { ttl: 7200, url: p => 'https://celestrak.org/NORAD/elements/gp.php?GROUP=' + ({ stations: 'stations', visual: 'visual', starlink: 'starlink', gps: 'gps-ops' }[p.get('g')] || 'stations') + '&FORMAT=tle' },
  avioes: { ttl: 60, url: () => 'https://opensky-network.org/api/states/all', opensky: true },
  clima: { ttl: 1200, url: p => 'https://api.open-meteo.com/v1/forecast?latitude=' + lista(p.get('lat'), -90, 90) + '&longitude=' + lista(p.get('lon'), -180, 180) + '&current=temperature_2m,wind_speed_10m,wind_direction_10m,precipitation,cloud_cover&timezone=GMT' },
  local: { ttl: 600, url: p => 'https://api.open-meteo.com/v1/forecast?latitude=' + num(p.get('lat'), -90, 90, 0) + '&longitude=' + num(p.get('lon'), -180, 180, 0) + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,precipitation,cloud_cover,weather_code&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max&timezone=auto&forecast_days=1' },
  mare: { ttl: 1800, url: p => 'https://marine-api.open-meteo.com/v1/marine?latitude=' + num(p.get('lat'), -90, 90, 0) + '&longitude=' + num(p.get('lon'), -180, 180, 0) + '&hourly=sea_level_height_msl,wave_height&timezone=auto&forecast_days=2' },
  busca: { ttl: 86400, url: p => 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&accept-language=pt-BR&q=' + enc(String(p.get('q') || '').slice(0, 160)) },
  reverso: { ttl: 86400, url: p => 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=pt-BR&lat=' + num(p.get('lat'), -90, 90, 0) + '&lon=' + num(p.get('lon'), -180, 180, 0) },
  cep: { ttl: 86400, url: p => 'https://viacep.com.br/ws/' + String(p.get('cep') || '').replace(/\D/g, '').slice(0, 8) + '/json/' },
  radios: { ttl: 3600, url: p => 'https://de1.api.radio-browser.info/json/stations/search?countrycode=' + String(p.get('cc') || 'BR').replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() + '&has_geo_info=true&hidebroken=true&is_https=true&order=clickcount&reverse=true&limit=600' },
  bikes: { ttl: 86400, url: () => 'https://api.citybik.es/v2/networks?fields=id,name,location' },
  bike: { ttl: 120, url: p => 'https://api.citybik.es/v2/networks/' + String(p.get('id') || '').replace(/[^a-z0-9-]/gi, '').slice(0, 80) },
  fotos: { ttl: 86400, url: p => 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=geosearch&ggsprimary=all&ggsnamespace=6&ggsradius=10000&ggslimit=40&ggscoord=' + num(p.get('lat'), -90, 90, 0) + '%7C' + num(p.get('lon'), -180, 180, 0) + '&prop=imageinfo%7Ccoordinates&iiprop=url%7Cuser&iiurlwidth=480' },
  osm: { ttl: 86400, url: p => {
    const r = Math.round(num(p.get('r'), 500, 80000, 30000)), la = num(p.get('lat'), -90, 90, 0), lo = num(p.get('lon'), -180, 180, 0), A = '(around:' + r + ',' + la + ',' + lo + ')';
    const q = { datacenters: 'nwr["telecom"="data_center"]' + A + ';nwr["building"="data_center"]' + A + ';', energia: 'nwr["power"="plant"]' + A + ';nwr["waterway"="dam"]' + A + ';', militar: 'nwr["landuse"="military"]' + A + ';nwr["military"]' + A + ';', cameras: 'node["man_made"="surveillance"]' + A + ';' }[p.get('tipo')];
    return q ? 'https://overpass-api.de/api/interpreter?data=' + enc('[out:json][timeout:25];(' + q + ');out center 400;') : '';
  } },
};
let osTok = null;
async function openskyToken() {
  const id = (Netlify.env.get('OPENSKY_CLIENT_ID') || '').trim(), sec = (Netlify.env.get('OPENSKY_CLIENT_SECRET') || '').trim();
  if (!id || !sec) return null;
  if (osTok && osTok.exp > Date.now()) return osTok.t;
  const r = await fetch('https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials&client_id=' + enc(id) + '&client_secret=' + enc(sec) });
  if (!r.ok) return null;
  const j = await r.json();
  osTok = { t: j.access_token, exp: Date.now() + ((j.expires_in || 1800) - 60) * 1000 };
  return osTok.t;
}
export default async (req) => {
  const p = new URL(req.url).searchParams;
  if (p.get('f') === 'avioes') return fetch(new URL('/api/avioes', req.url));
  const F = FONTES[p.get('f')];
  if (!F) return new Response('Fonte desconhecida.', { status: 404 });
  const url = F.url(p);
  if (!url) return new Response('Pedido inválido.', { status: 400 });
  const headers = { 'user-agent': 'ORION/1.0 (assistente pessoal; ' + new URL(req.url).host + ')', accept: '*/*' };
  if (F.opensky) { const t = await openskyToken().catch(() => null); if (t) headers.authorization = 'Bearer ' + t; }
  let r;
  try { r = await fetch(url, { headers }); }
  catch (e) { return new Response('A fonte não respondeu.', { status: 502 }); }
  if (!r.ok) return new Response('A fonte respondeu ' + r.status + '.', { status: 502 });
  return new Response(r.body, { status: 200, headers: {
    'content-type': r.headers.get('content-type') || 'text/plain; charset=utf-8',
    'cache-control': 'public, max-age=' + Math.min(F.ttl, 300),
    'netlify-cdn-cache-control': 'public, s-maxage=' + F.ttl + ', stale-while-revalidate=' + F.ttl,
    'netlify-vary': 'query',
  } });
};
export const config = { path: '/api/dados', cache: 'manual' };
