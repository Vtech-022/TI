/* ORION · Olho de Deus — camadas, busca e cartões do globo.
   Só dados públicos e reais: USGS, NASA FIRMS, GDACS, CelesTrak, OpenSky, Open-Meteo,
   NASA GIBS, OpenStreetMap (Nominatim e Overpass), ViaCEP, Radio Browser, CityBikes e
   Wikimedia Commons. Nada é inventado: se uma fonte não responde, a camada diz isso. */
(function () {
  'use strict';
  const O = window.O = window.O || {};
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, a, b, d) => { v = parseFloat(v); return isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
  const fmt = (n, d) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: d == null ? 0 : d, minimumFractionDigits: d || 0 });
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'agora' : m < 60 ? 'há ' + m + ' min' : m < 1440 ? 'há ' + Math.round(m / 60) + ' h' : 'há ' + Math.round(m / 1440) + ' d'; };
  const hhmm = d => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  /* ---------- fontes (o mesmo mapa existe na função do Netlify) ---------- */
  const enc = encodeURIComponent;
  const FONTE = {
    terremotos: () => 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson',
    queimadas: p => 'https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/csv/MODIS_C6_1_' + (p.r === 'mundo' ? 'Global' : 'South_America') + '_24h.csv',
    gdacs: () => 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC;FL;VO;DR&alertlevel=Green;Orange;Red',
    satelites: p => 'https://celestrak.org/NORAD/elements/gp.php?GROUP=' + ({ stations: 'stations', visual: 'visual', starlink: 'starlink', gps: 'gps-ops' }[p.g] || 'stations') + '&FORMAT=tle',
    avioes: () => 'https://opensky-network.org/api/states/all',
    clima: p => 'https://api.open-meteo.com/v1/forecast?latitude=' + p.lat + '&longitude=' + p.lon + '&current=temperature_2m,wind_speed_10m,wind_direction_10m,precipitation,cloud_cover&timezone=GMT',
    local: p => 'https://api.open-meteo.com/v1/forecast?latitude=' + num(p.lat, -90, 90, 0) + '&longitude=' + num(p.lon, -180, 180, 0) + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,precipitation,cloud_cover,weather_code&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max&timezone=auto&forecast_days=1',
    mare: p => 'https://marine-api.open-meteo.com/v1/marine?latitude=' + num(p.lat, -90, 90, 0) + '&longitude=' + num(p.lon, -180, 180, 0) + '&hourly=sea_level_height_msl,wave_height&timezone=auto&forecast_days=2',
    busca: p => 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&accept-language=pt-BR&q=' + enc(String(p.q || '').slice(0, 160)),
    reverso: p => 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=pt-BR&lat=' + num(p.lat, -90, 90, 0) + '&lon=' + num(p.lon, -180, 180, 0),
    cep: p => 'https://viacep.com.br/ws/' + String(p.cep || '').replace(/\D/g, '').slice(0, 8) + '/json/',
    radios: p => 'https://de1.api.radio-browser.info/json/stations/search?countrycode=' + String(p.cc || 'BR').replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() + '&has_geo_info=true&hidebroken=true&is_https=true&order=clickcount&reverse=true&limit=600',
    bikes: () => 'https://api.citybik.es/v2/networks?fields=id,name,location',
    bike: p => 'https://api.citybik.es/v2/networks/' + String(p.id || '').replace(/[^a-z0-9-]/gi, '').slice(0, 80),
    fotos: p => 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=geosearch&ggsprimary=all&ggsnamespace=6&ggsradius=10000&ggslimit=40&ggscoord=' + num(p.lat, -90, 90, 0) + '%7C' + num(p.lon, -180, 180, 0) + '&prop=imageinfo%7Ccoordinates&iiprop=url%7Cuser&iiurlwidth=480',
    osm: p => {
      const r = Math.round(num(p.r, 500, 80000, 30000)), la = num(p.lat, -90, 90, 0), lo = num(p.lon, -180, 180, 0), A = '(around:' + r + ',' + la + ',' + lo + ')';
      const q = { datacenters: 'nwr["telecom"="data_center"]' + A + ';nwr["building"="data_center"]' + A + ';', energia: 'nwr["power"="plant"]' + A + ';nwr["waterway"="dam"]' + A + ';', militar: 'nwr["landuse"="military"]' + A + ';nwr["military"]' + A + ';', cameras: 'node["man_made"="surveillance"]' + A + ';' }[p.tipo];
      return q ? 'https://overpass-api.de/api/interpreter?data=' + enc('[out:json][timeout:25];(' + q + ');out center 400;') : '';
    },
  };
  window.ORION_FONTES = { direto: (f, p) => (FONTE[f] ? { url: FONTE[f](p || {}) } : null) };
  const SESSION = 'orion-olho-' + Math.random().toString(16).slice(2) + Date.now().toString(16);
  async function txt(f, p) {
    p = p || {};
    if (window.ORION_PLATFORM) return window.ORION_PLATFORM.dados(f, p);
    const url = FONTE[f] && FONTE[f](p);
    if (!url) throw { code: 'sem_fonte' };
    const cap = O.cap || {};
    if (cap.mcp) { // dentro do Claude: busca pelo conector de internet
      const r = await cap.mcp.callTool('Parallel Search', 'web_fetch', { urls: [url], full_content: true, objective: 'Conteúdo bruto (JSON, CSV ou texto) desta URL', session_id: SESSION });
      const res = ((r.payload || {}).results || [])[0];
      if (!res || !res.full_content) throw { code: 'erro_dados' };
      return res.full_content;
    }
    const r = await fetch(url); if (!r.ok) throw { code: 'erro_dados', status: r.status }; return r.text();
  }
  function J(t) { try { return JSON.parse(t); } catch (e) { return JSON.parse(String(t).replace(/\n/g, '')); } }

  /* ---------- catálogo de camadas ---------- */
  const IC = {
    mov: '<path d="M3 13l8-2 4-7 2 1-2 7 5 2-1 2-6-1-4 5-2-1 2-5-5 1z"/>',
    esp: '<circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-25 12 12)"/>',
    eve: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
    cli: '<path d="M7 17a4 4 0 010-8 6 6 0 0111.3 1.7A3.5 3.5 0 0117.5 17z"/>',
    cid: '<path d="M3 21V9l5-3v15M8 21V4l7 3v14M15 21V11l6 2v8M2 21h20"/>',
    cam: '<path d="M3 8h11l4-3v14l-4-3H3z"/><circle cx="9" cy="12" r="2"/>',
    inf: '<path d="M4 20V8l8-5 8 5v12M9 20v-6h6v6"/>',
    map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
    pes: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6"/>',
  };
  const GRUPOS = [
    { k: 'mov', t: 'Movimento', ls: ['avioes'] },
    { k: 'esp', t: 'Espaço', ls: ['estacoes', 'visiveis', 'starlink', 'gps'] },
    { k: 'eve', t: 'Eventos', ls: ['terremotos', 'queimadas', 'ciclones', 'vulcoes', 'enchentes'] },
    { k: 'cli', t: 'Clima', ls: ['vento', 'temperatura', 'nuvens', 'chuva', 'mare'] },
    { k: 'cid', t: 'Cidade', ls: ['radios', 'bicicletas', 'fotos'] },
    { k: 'cam', t: 'Câmeras', ls: ['cameras'] },
    { k: 'inf', t: 'Infra', ls: ['datacenters', 'energia', 'militar'] },
    { k: 'map', t: 'Mapa', ls: ['m_neon', 'm_relevo', 'm_ontem', 'm_noite'] },
    { k: 'pes', t: 'Pessoal', ls: ['minhacidade', 'agenda'] },
  ];
  const L = {
    avioes: { t: 'Aviões no ar', d: 'OpenSky Network ou ADSB.lol', every: 90 },
    estacoes: { t: 'Estações espaciais', d: 'ISS, Tiangong e naves acopladas · CelesTrak' },
    visiveis: { t: 'Satélites mais visíveis', d: 'Os mais brilhantes no céu · CelesTrak' },
    starlink: { t: 'Starlink', d: 'Constelação inteira · CelesTrak' },
    gps: { t: 'GPS', d: 'Satélites de navegação · CelesTrak' },
    terremotos: { t: 'Terremotos 24 h', d: 'Magnitude 2,5 ou mais · USGS', scale: true, every: 300 },
    queimadas: { t: 'Queimadas 24 h', d: 'Focos de calor na América do Sul · NASA FIRMS', every: 1800 },
    ciclones: { t: 'Ciclones', d: 'Ativos agora · GDACS' },
    vulcoes: { t: 'Vulcões', d: 'Erupções em alerta · GDACS' },
    enchentes: { t: 'Enchentes e secas', d: 'Alertas em andamento · GDACS' },
    vento: { t: 'Vento', d: 'Partículas no sentido do vento · Open-Meteo' },
    temperatura: { t: 'Temperatura agora', d: 'Mapa de calor · Open-Meteo' },
    nuvens: { t: 'Nuvens agora', d: 'Cobertura de nuvens do modelo · Open-Meteo' },
    chuva: { t: 'Chuva agora', d: 'Precipitação na última hora · Open-Meteo' },
    mare: { t: 'Tábua da maré', d: 'No lugar buscado, se for costa · Open-Meteo Marine', local: true },
    radios: { t: 'Rádios', d: 'Estações perto do lugar buscado · Radio Browser', local: true },
    bicicletas: { t: 'Bicicletas compartilhadas', d: 'Estações e bikes livres · CityBikes', local: true },
    fotos: { t: 'Fotos do lugar', d: 'Até 10 km do ponto · Wikimedia Commons', local: true },
    cameras: { t: 'Câmeras mapeadas', d: 'Câmeras registradas no OpenStreetMap, até 3 km', local: true },
    datacenters: { t: 'Datacenters', d: 'OpenStreetMap, até 60 km', local: true },
    energia: { t: 'Usinas e represas', d: 'OpenStreetMap, até 80 km', local: true },
    militar: { t: 'Áreas militares', d: 'Áreas públicas no OpenStreetMap, até 60 km', local: true },
    m_neon: { t: 'ORION', d: 'Mar e terra em azul com contornos', radio: true },
    m_relevo: { t: 'Relevo e oceanos', d: 'Blue Marble · NASA GIBS', radio: true },
    m_ontem: { t: 'Imagem de satélite de ontem', d: 'MODIS Terra cor real · NASA GIBS', radio: true },
    m_noite: { t: 'Luzes das cidades à noite', d: 'Black Marble · NASA GIBS', radio: true },
    minhacidade: { t: 'Minha cidade', d: 'Clima e hora de onde você está' },
    agenda: { t: 'Compromissos de hoje', d: 'Locais da sua agenda conectada' },
  };
  const ST = { on: {}, st: {}, n: {}, data: {}, focus: null, grupo: null, mapa: 'm_neon', timers: {}, sats: {}, radio: null };
  try { Object.assign(ST.on, JSON.parse(localStorage.getItem('orion-olho-camadas') || '{}')); ST.mapa = localStorage.getItem('orion-olho-mapa') || 'm_neon'; } catch (e) { /* ok */ }
  if (!Object.keys(ST.on).length) { ST.on.terremotos = true; ST.on.queimadas = true; ST.on.estacoes = true; }
  const saveOn = () => { try { localStorage.setItem('orion-olho-camadas', JSON.stringify(ST.on)); localStorage.setItem('orion-olho-mapa', ST.mapa); } catch (e) { /* ok */ } };

  let G = null, geo = null, brasil = null, booted = false;
  const magCor = m => (m >= 6 ? '#ff3b30' : m >= 5 ? '#ff8a1f' : m >= 4 ? '#ffd60a' : '#a3e635');

  /* ---------- carregamento das camadas ---------- */
  function setSt(id, s, n) { ST.st[id] = s; if (n != null) ST.n[id] = n; paintPanel(); paintBar(); }
  async function carregar(id, force) {
    if (!G) return;
    if (L[id].local && !ST.focus) { setSt(id, 'precisa'); return; }
    setSt(id, 'carregando');
    try {
      await LOAD[id](force);
      if (!ST.on[id]) { G.removeLayer(id); return; }
      if (ST.st[id] === 'carregando') setSt(id, 'ok');
    } catch (e) {
      console.warn('camada', id, e);
      setSt(id, 'erro');
    }
    if (L[id].every && ST.on[id]) { clearTimeout(ST.timers[id]); ST.timers[id] = setTimeout(() => { if (ST.on[id]) carregar(id, true); }, L[id].every * 1000); }
  }
  function desligar(id) {
    clearTimeout(ST.timers[id]); G.removeLayer(id); ST.st[id] = ''; ST.n[id] = null;
    if (id === 'vento') G.setWind(null);
    if (['temperatura', 'nuvens', 'chuva'].includes(id)) G.overlay(id, null);
    if (ST.sats[id]) delete ST.sats[id];
    if (id === 'mare') paintPlace();
    paintPanel(); paintBar();
  }
  function pip(lat, lon, polys) {
    for (const poly of polys) {
      let inside = false; const ring = poly[0];
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1]; if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside; }
      if (inside) return true;
    }
    return false;
  }

  let climaCache = null;
  async function clima() {
    if (climaCache && Date.now() - climaCache.t < 20 * 60e3) return climaCache;
    const lats = [], lons = [], lat0 = -60, lon0 = -180, dlat = 10, dlon = 15, nlat = 14, nlon = 24;
    for (let y = 0; y < nlat; y++) for (let x = 0; x < nlon; x++) { lats.push(lat0 + y * dlat); lons.push(lon0 + x * dlon); }
    const arr = J(await txt('clima', { lat: lats.join(','), lon: lons.join(',') }));
    const list = Array.isArray(arr) ? arr : [arr];
    const u = [], v = [], t = [], c = [], pr = [];
    list.forEach((p, i) => { const cu = p.current || {}; const sp = cu.wind_speed_10m || 0, dir = (cu.wind_direction_10m || 0) * Math.PI / 180; u[i] = -sp * Math.sin(dir); v[i] = -sp * Math.cos(dir); t[i] = cu.temperature_2m; c[i] = cu.cloud_cover; pr[i] = cu.precipitation; });
    climaCache = { t: Date.now(), f: { lat0, lon0, dlat, dlon, nlat, nlon, u, v }, temp: t, cloud: c, rain: pr };
    return climaCache;
  }
  function gridCanvas(vals, color) {
    const { lat0, lon0, dlat, dlon, nlat, nlon } = climaCache.f;
    const W = 720, H = 360, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d'), img = c.createImageData(W, H);
    for (let py = 0; py < H; py++) {
      const lat = 90 - (py + 0.5) / H * 180;
      for (let px = 0; px < W; px++) {
        const lon = -180 + (px + 0.5) / W * 360;
        let x = (lon - lon0) / dlon; x = ((x % nlon) + nlon) % nlon; let y = (lat - lat0) / dlat;
        const k = 4 * (py * W + px);
        if (y < -0.6 || y > nlat - 0.4) { img.data[k + 3] = 0; continue; }
        y = Math.max(0, Math.min(nlat - 1.001, y));
        const x0 = Math.floor(x), y0 = Math.floor(y), x1 = (x0 + 1) % nlon, y1 = Math.min(nlat - 1, y0 + 1), fx = x - x0, fy = y - y0;
        const g = (yy, xx) => { const q = vals[yy * nlon + xx]; return q == null ? NaN : q; };
        const val = (g(y0, x0) * (1 - fx) + g(y0, x1) * fx) * (1 - fy) + (g(y1, x0) * (1 - fx) + g(y1, x1) * fx) * fy;
        if (!isFinite(val)) { img.data[k + 3] = 0; continue; }
        const [r, gg, b, a] = color(val);
        img.data[k] = r; img.data[k + 1] = gg; img.data[k + 2] = b; img.data[k + 3] = a;
      }
    }
    c.putImageData(img, 0, 0);
    return cv;
  }
  const tempCor = t => { const s = [[-30, [70, 40, 200]], [-10, [40, 120, 255]], [0, [60, 200, 255]], [10, [80, 230, 160]], [20, [250, 230, 80]], [30, [255, 140, 40]], [40, [230, 40, 40]]]; let a = s[0], b = s[s.length - 1]; for (let i = 0; i < s.length - 1; i++) if (t >= s[i][0] && t <= s[i + 1][0]) { a = s[i]; b = s[i + 1]; break; } if (t < s[0][0]) b = a; const f = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]); return [0, 1, 2].map(j => Math.round(a[1][j] + (b[1][j] - a[1][j]) * f)).concat([215]); };

  function parseTLE(t) {
    const ln = String(t).replace(/\r/g, '').split('\n').map(s => s.trimEnd()).filter(Boolean), out = [];
    for (let i = 0; i + 2 < ln.length + 1; i++) {
      if (ln[i + 1] && ln[i + 2] && ln[i + 1].startsWith('1 ') && ln[i + 2].startsWith('2 ')) {
        try { out.push({ nome: ln[i].trim(), rec: satellite.twoline2satrec(ln[i + 1], ln[i + 2]), norad: ln[i + 1].slice(2, 7).trim() }); } catch (e) { /* ignora */ }
        i += 2;
      }
    }
    return out;
  }
  function satPos(rec, d, gm) {
    const pv = satellite.propagate(rec, d);
    if (!pv || !pv.position) return null;
    const g = satellite.eciToGeodetic(pv.position, gm);
    const alt = g.height, vis = alt < 2000 ? alt : 2000 + (alt - 2000) * 0.05;
    const v = pv.velocity ? Math.hypot(pv.velocity.x, pv.velocity.y, pv.velocity.z) : 0;
    return { lat: satellite.degreesLat(g.latitude), lon: satellite.degreesLong(g.longitude), alt: vis / 6371, km: alt, vel: v };
  }
  function tickSats() {
    const d = new Date(), gm = satellite.gstime(d);
    for (const id in ST.sats) { const S = ST.sats[id]; const pos = S.list.map(s => satPos(s.rec, d, gm)); pos.forEach((p, i) => { if (p) { S.items[i].km = p.km; S.items[i].vel = p.vel; } }); G.moveLayer(id, pos); }
  }
  async function sats(id, g, cor, size) {
    if (typeof satellite === 'undefined') throw new Error('satellite.js');
    const list = parseTLE(await txt('satelites', { g }));
    const d = new Date(), gm = satellite.gstime(d);
    const items = [], ok = [];
    list.forEach(s => { const p = satPos(s.rec, d, gm); if (p) { ok.push(s); items.push({ lat: p.lat, lon: p.lon, alt: p.alt, km: p.km, vel: p.vel, nome: s.nome, norad: s.norad, color: cor, size: id === 'estacoes' && /ISS \(ZARYA\)|TIANHE/.test(s.nome) ? size * 2.4 : size }); } });
    G.setLayer(id, items, { kind: 'sat', order: 3 });
    ST.sats[id] = { list: ok, items };
    setSt(id, 'ok', items.length);
  }

  const gdacsCache = { t: 0, data: null };
  async function gdacs() {
    if (gdacsCache.data && Date.now() - gdacsCache.t < 15 * 60e3) return gdacsCache.data;
    const j = J(await txt('gdacs'));
    const seen = new Set();
    gdacsCache.data = (j.features || []).filter(f => { if (!f.geometry || f.geometry.type !== 'Point') return false; const p = f.properties || {}; const to = Date.parse(p.todate || ''); const cur = String(p.iscurrent) === 'true' || (to && Date.now() - to < 4 * 864e5); const k = p.eventtype + (p.eventid || p.name); if (!cur || seen.has(k)) return false; seen.add(k); return true; }).map(f => { const p = f.properties || {}; return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], tipo: p.eventtype, nome: p.name || p.eventname || '', alerta: p.alertlevel || '', sev: (p.severitydata || {}).severitytext || '', pais: p.country || '', de: p.fromdate, url: (p.url || {}).report || '' }; });
    gdacsCache.t = Date.now();
    return gdacsCache.data;
  }
  const alertaCor = a => (/red/i.test(a) ? '#ff3b30' : /orange/i.test(a) ? '#ff8a1f' : '#5fe0a0');
  async function gdacsLayer(id, tipos, rot) {
    const ev = (await gdacs()).filter(e => tipos.includes(e.tipo));
    G.setLayer(id, ev.map(e => Object.assign({ color: alertaCor(e.alerta), size: 26, rot }, e)), { kind: 'ring', order: 4 });
    setSt(id, 'ok', ev.length);
  }
  async function osmLayer(id, tipo, raio, cor) {
    const f = ST.focus;
    const j = J(await txt('osm', { tipo, lat: f.lat, lon: f.lon, r: raio }));
    const items = (j.elements || []).map(e => { const la = e.lat != null ? e.lat : e.center && e.center.lat, lo = e.lon != null ? e.lon : e.center && e.center.lon; if (la == null) return null; const tg = e.tags || {}; return { lat: la, lon: lo, nome: tg.name || tg.operator || '', tags: tg, osm: e.type + '/' + e.id, color: cor, size: 6, tipo }; }).filter(Boolean);
    G.setLayer(id, items, { kind: 'dot', order: 6 });
    setSt(id, 'ok', items.length);
  }

  const LOAD = {
    async terremotos() {
      const j = J(await txt('terremotos'));
      const items = (j.features || []).map(f => { const p = f.properties || {}, c = f.geometry.coordinates; return { lat: c[1], lon: c[0], prof: c[2], mag: p.mag, lugar: p.place, quando: p.time, url: p.url, tsunami: p.tsunami, color: magCor(p.mag), size: 16 + Math.max(0, p.mag) * 8 }; });
      G.setLayer('terremotos', items, { kind: 'ring', order: 4 });
      const mx = items.reduce((a, b) => (b.mag > (a ? a.mag : -9) ? b : a), null);
      ST.data.terremotos = { items, max: mx };
      setSt('terremotos', 'ok', items.length);
    },
    async queimadas() {
      const rows = String(await txt('queimadas', { r: 'sa' })).replace(/\r/g, '').split('\n');
      const h = rows.shift().split(','), I = n => h.indexOf(n);
      const iLa = I('latitude'), iLo = I('longitude'), iF = I('frp'), iC = I('confidence'), iD = I('acq_date'), iT = I('acq_time'), iS = I('satellite');
      const items = [];
      for (const r of rows) { if (!r) continue; const c = r.split(','); const la = +c[iLa], lo = +c[iLo]; if (!isFinite(la) || !isFinite(lo)) continue; const frp = +c[iF] || 0; items.push({ lat: la, lon: lo, frp, conf: c[iC], data: c[iD], hora: c[iT], sat: c[iS], color: frp > 60 ? '#ff2a1a' : frp > 20 ? '#ff4d1f' : '#ff8a1f', size: 2.6 + Math.min(3.4, Math.log2(1 + frp) * 0.7), br: false }); }
      let nBr = 0;
      if (brasil) for (const it of items) if (it.lat < 6 && it.lat > -34 && it.lon > -74 && it.lon < -34 && pip(it.lat, it.lon, brasil)) { it.br = true; nBr++; }
      G.setLayer('queimadas', items, { kind: 'dot', order: 3, additive: false });
      ST.data.queimadas = { total: items.length, br: nBr };
      setSt('queimadas', 'ok', brasil ? nBr : items.length);
    },
    ciclones: () => gdacsLayer('ciclones', ['TC'], 'Ciclone'),
    vulcoes: () => gdacsLayer('vulcoes', ['VO'], 'Vulcão'),
    enchentes: () => gdacsLayer('enchentes', ['FL', 'DR'], 'Alerta'),
    estacoes: () => sats('estacoes', 'stations', '#ffffff', 5),
    visiveis: () => sats('visiveis', 'visual', '#7fe7ff', 3),
    starlink: () => sats('starlink', 'starlink', '#cfd8ff', 1.6),
    gps: () => sats('gps', 'gps', '#ffd27a', 4),
    async avioes() {
      const j = J(await txt('avioes'));
      const items = (j.states || []).filter(s => s[5] != null && s[6] != null && !s[8]).map(s => ({ lat: s[6], lon: s[5], voo: (s[1] || '').trim(), pais: s[2], altm: s[13] != null ? s[13] : s[7], vel: s[9], rumo: s[10], icao: s[0], color: '#ffd60a', size: 2.4, alt: 0.006 }));
      G.setLayer('avioes', items, { kind: 'dot', order: 2 });
      setSt('avioes', 'ok', items.length);
    },
    async vento() { const c = await clima(); G.setWind(c.f); setSt('vento', 'ok'); },
    async temperatura() { const c = await clima(); await G.overlay('temperatura', gridCanvas(c.temp, tempCor), 0.78); setSt('temperatura', 'ok'); },
    async nuvens() { const c = await clima(); await G.overlay('nuvens', gridCanvas(c.cloud, v => [255, 255, 255, Math.round(Math.max(0, v - 15) / 85 * 200)]), 0.75); setSt('nuvens', 'ok'); },
    async chuva() { const c = await clima(); await G.overlay('chuva', gridCanvas(c.rain, v => (v <= 0.05 ? [0, 0, 0, 0] : [60, 150, 255, Math.round(Math.min(1, v / 4) * 220 + 35)])), 0.85); setSt('chuva', 'ok'); },
    async mare() {
      const f = ST.focus, j = J(await txt('mare', { lat: f.lat, lon: f.lon }));
      const hs = (j.hourly || {}).sea_level_height_msl || [];
      const ok = hs.some(v => v != null);
      ST.data.mare = ok ? { t: j.hourly.time, h: hs, onda: j.hourly.wave_height, off: j.utc_offset_seconds } : null;
      setSt('mare', ok ? 'ok' : 'vazio'); paintPlace();
    },
    async radios() {
      const f = ST.focus;
      const arr = J(await txt('radios', { cc: f.cc || 'BR' }));
      const near = arr.filter(s => s.geo_lat != null && s.geo_long != null).map(s => ({ s, d: dist(f.lat, f.lon, s.geo_lat, s.geo_long) })).filter(x => x.d < 120).sort((a, b) => a.d - b.d).slice(0, 80);
      const items = near.map(({ s, d }) => ({ lat: s.geo_lat + (Math.random() - 0.5) * 0.01, lon: s.geo_long + (Math.random() - 0.5) * 0.01, nome: (s.name || '').trim(), url: s.url_resolved || s.url, site: s.homepage, tags: s.tags, cod: s.codec, km: d, color: '#c084fc', size: 6 }));
      G.setLayer('radios', items, { kind: 'dot', order: 6 });
      setSt('radios', items.length ? 'ok' : 'vazio', items.length);
    },
    async bicicletas() {
      const f = ST.focus;
      if (!ST.data.redes) ST.data.redes = J(await txt('bikes')).networks || [];
      const rede = ST.data.redes.map(n => ({ n, d: dist(f.lat, f.lon, n.location.latitude, n.location.longitude) })).sort((a, b) => a.d - b.d)[0];
      if (!rede || rede.d > 60) { G.removeLayer('bicicletas'); setSt('bicicletas', 'vazio', 0); return; }
      const net = J(await txt('bike', { id: rede.n.id })).network || {};
      const items = (net.stations || []).map(s => ({ lat: s.latitude, lon: s.longitude, nome: s.name, livres: s.free_bikes, vagas: s.empty_slots, rede: net.name, quando: s.timestamp, color: s.free_bikes > 0 ? '#34d399' : '#64748b', size: 4.5 }));
      G.setLayer('bicicletas', items, { kind: 'dot', order: 6 });
      ST.data.bicicletas = { rede: net.name, livres: items.reduce((a, b) => a + (b.livres || 0), 0) };
      setSt('bicicletas', 'ok', items.length);
    },
    async fotos() {
      const f = ST.focus, j = J(await txt('fotos', { lat: f.lat, lon: f.lon }));
      const items = Object.values((j.query || {}).pages || {}).map(p => { const c = (p.coordinates || [])[0], ii = (p.imageinfo || [])[0] || {}; return c ? { lat: c.lat, lon: c.lon, nome: String(p.title || '').replace(/^File:|\.[a-z0-9]+$/gi, ''), img: ii.thumburl, url: ii.descriptionurl, autor: ii.user, color: '#f472b6', size: 5 } : null; }).filter(Boolean);
      G.setLayer('fotos', items, { kind: 'dot', order: 6 });
      setSt('fotos', items.length ? 'ok' : 'vazio', items.length);
    },
    cameras: () => osmLayer('cameras', 'cameras', 3000, '#f87171'),
    datacenters: () => osmLayer('datacenters', 'datacenters', 60000, '#38bdf8'),
    energia: () => osmLayer('energia', 'energia', 80000, '#facc15'),
    militar: () => osmLayer('militar', 'militar', 60000, '#a3a3a3'),
    async minhacidade() {
      const c = localStorage.getItem('orion-cidade');
      if (!c) { setSt('minhacidade', 'precisa'); return; }
      const r = J(await txt('busca', { q: c }))[0];
      if (!r) { setSt('minhacidade', 'vazio'); return; }
      G.setLayer('minhacidade', [{ lat: +r.lat, lon: +r.lon, nome: c, color: '#ff7a1a', size: 9, casa: true }], { kind: 'ring', order: 8 });
      setSt('minhacidade', 'ok');
    },
    async agenda() {
      if (!O.hooks || !O.hooks.agenda) { setSt('agenda', 'precisa'); return; }
      const ev = (await O.hooks.agenda()).filter(e => e.local && !/^https?:|meet\.google|teams\.microsoft|zoom\.us/i.test(e.local));
      const items = [];
      for (const e of ev.slice(0, 8)) { try { const r = J(await txt('busca', { q: e.local }))[0]; if (r) items.push({ lat: +r.lat, lon: +r.lon, nome: e.titulo, hora: e.hora, local: e.local, color: '#ff7a1a', size: 8 }); } catch (er) { /* sem endereço */ } await new Promise(r => setTimeout(r, 1100)); }
      G.setLayer('agenda', items, { kind: 'ring', order: 8 });
      setSt('agenda', items.length ? 'ok' : 'vazio', items.length);
    },
  };
  function dist(a, b, c, d) { const R = 6371, D = Math.PI / 180, x = Math.sin((c - a) * D / 2) ** 2 + Math.cos(a * D) * Math.cos(c * D) * Math.sin((d - b) * D / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }

  /* ---------- estilos de mapa ---------- */
  function ontem() { const d = new Date(Date.now() - 864e5); return d.toISOString().slice(0, 10); }
  const WMS = (layer, time, fmt) => 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&LAYERS=' + layer + '&STYLES=&SRS=EPSG:4326&BBOX=-180,-90,180,90&WIDTH=4096&HEIGHT=2048&FORMAT=' + (fmt || 'image/jpeg') + (time ? '&TIME=' + time : '');
  async function mapa(id) {
    ST.mapa = id; saveOn(); paintPanel();
    const src = { m_relevo: { day: WMS('BlueMarble_ShadedRelief_Bathymetry'), night: WMS('VIIRS_Black_Marble') }, m_ontem: { day: WMS('MODIS_Terra_CorrectedReflectance_TrueColor', ontem()), night: WMS('VIIRS_Black_Marble') }, m_noite: { day: WMS('VIIRS_Black_Marble'), night: WMS('VIIRS_Black_Marble'), lines: true } }[id];
    if (!src) { G.setStyle('neon'); return; }
    setSt(id, 'carregando');
    try { await G.setStyle(id, src); setSt(id, 'ok'); }
    catch (e) { setSt(id, 'erro'); toast('A imagem da NASA não carregou agora. Voltei para o mapa ORION.'); ST.mapa = 'm_neon'; G.setStyle('neon'); paintPanel(); }
  }

  /* ---------- interface ---------- */
  function toast(t) { if (O.hooks && O.hooks.toast) O.hooks.toast(t); }
  function stTxt(id) {
    const s = ST.st[id], n = ST.n[id];
    if (s === 'carregando') return '<span class="ls ld">carregando</span>';
    if (s === 'erro') return '<span class="ls er">fonte fora do ar</span>';
    if (s === 'precisa') return '<span class="ls pc">' + (id === 'agenda' ? 'conecte a agenda' : id === 'minhacidade' ? 'diga sua cidade' : 'busque um lugar') + '</span>';
    if (s === 'vazio') return '<span class="ls">nada por perto</span>';
    if (id === 'terremotos' && ST.data.terremotos && ST.data.terremotos.max) return '<span class="lv">' + n + ' · M ' + fmt(ST.data.terremotos.max.mag, 1) + '</span>';
    if (n != null && s === 'ok') return '<span class="lv">' + fmt(n) + '</span>';
    return ST.on[id] && s === 'ok' ? '<span class="lv">ligado</span>' : '';
  }
  function paintRail() {
    $('#olRail').innerHTML = GRUPOS.map(g => { const n = g.k === 'map' ? 0 : g.ls.filter(id => ST.on[id]).length; return '<button data-g="' + g.k + '" aria-pressed="' + (ST.grupo === g.k) + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + IC[g.k] + '</svg><span>' + g.t + '</span>' + (n ? '<i>' + n + '</i>' : '') + '</button>'; }).join('');
  }
  function paintPanel() {
    paintRail();
    const P = $('#olPanel');
    const g = GRUPOS.find(x => x.k === ST.grupo);
    if (!g) { P.hidden = true; return; }
    P.hidden = false;
    const on = g.ls.filter(id => (L[id].radio ? ST.mapa === id : ST.on[id])).length;
    P.innerHTML = '<header><div><b>' + g.t + '</b><small>' + (g.k === 'map' ? 'estilo do globo' : on + ' de ' + g.ls.length + ' no mapa') + '</small></div><button class="x" data-close aria-label="Fechar">×</button></header>' +
      (g.ls.some(id => L[id].local) ? '<p class="olfoc">' + (ST.focus ? 'Perto de <b>' + esc(ST.focus.nome) + '</b>' : 'Busque um lugar no alto para ver o que há por perto.') + '</p>' : '') +
      g.ls.map(id => {
        const l = L[id], act = l.radio ? ST.mapa === id : !!ST.on[id];
        return '<label class="lr' + (act ? ' on' : '') + '"><span class="lt"><b>' + l.t + '</b><small>' + l.d + '</small></span>' + stTxt(id) +
          '<input type="' + (l.radio ? 'radio' : 'checkbox') + '" name="' + (l.radio ? 'olmapa' : id) + '" data-l="' + id + '"' + (act ? ' checked' : '') + '><i class="sw"></i>' +
          (l.scale && act ? '<span class="mscale"><i></i><em>&lt;4</em><em>4</em><em>5</em><em>6+</em></span>' : '') +
          (id === 'minhacidade' ? '<span class="olcity"><input id="olCity" placeholder="Ex.: São Paulo, SP" value="' + esc(localStorage.getItem('orion-cidade') || '') + '"><button class="btn" id="olCitySave" type="button">Salvar</button></span>' : '') + '</label>';
      }).join('');
  }
  function paintBar() {
    const parts = [];
    if (ST.on.terremotos && ST.data.terremotos) parts.push('<b>' + ST.n.terremotos + '</b> terremotos 24 h' + (ST.data.terremotos.max ? ', maior M ' + fmt(ST.data.terremotos.max.mag, 1) : ''));
    if (ST.on.queimadas && ST.data.queimadas) parts.push('<b>' + fmt(ST.data.queimadas.br || ST.data.queimadas.total) + '</b> focos de queimada ' + (ST.data.queimadas.br ? 'no Brasil' : 'na América do Sul'));
    const ns = ['estacoes', 'visiveis', 'starlink', 'gps'].filter(id => ST.on[id] && ST.n[id]).reduce((a, id) => a + ST.n[id], 0);
    if (ns) parts.push('<b>' + fmt(ns) + '</b> satélites');
    if (ST.on.avioes && ST.n.avioes) parts.push('<b>' + fmt(ST.n.avioes) + '</b> aviões no ar');
    ['ciclones', 'vulcoes', 'enchentes'].forEach(id => { if (ST.on[id] && ST.n[id] != null) parts.push('<b>' + ST.n[id] + '</b> ' + L[id].t.toLowerCase()); });
    $('#olBar').innerHTML = '<span class="olst">' + (parts.join('<i>·</i>') || 'Ligue camadas no menu à direita') + '</span><span class="olutc">' + new Date().toISOString().slice(11, 16) + ' UTC</span>';
  }

  /* cartões */
  function card(h) { const c = $('#olCard'); if (!h) { c.hidden = true; c.innerHTML = ''; return; } c.hidden = false; c.innerHTML = '<button class="x" data-cclose aria-label="Fechar">×</button>' + h; }
  const row = (k, v) => (v == null || v === '' ? '' : '<div class="cr"><span>' + k + '</span><b>' + v + '</b></div>');
  function pick(p) {
    const it = p.item, id = p.layer;
    G.setFocus(it.lat, it.lon);
    let h = '';
    if (id === 'terremotos') h = '<small class="ck" style="color:' + it.color + '">Terremoto</small><h3>M ' + fmt(it.mag, 1) + ' · ' + esc(it.lugar) + '</h3>' + row('Quando', ago(it.quando) + ' (' + new Date(it.quando).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) + ')') + row('Profundidade', fmt(it.prof, 0) + ' km') + row('Alerta de tsunami', it.tsunami ? 'sim' : 'não') + (it.url ? '<a class="btn" href="' + esc(it.url) + '" target="_blank" rel="noopener">Ver no USGS ↗</a>' : '');
    else if (id === 'queimadas') h = '<small class="ck" style="color:#ff6a1f">Foco de calor</small><h3>' + (it.br ? 'No Brasil' : 'América do Sul') + ' · ' + fmt(it.lat, 3) + ', ' + fmt(it.lon, 3) + '</h3>' + row('Potência (FRP)', fmt(it.frp, 1) + ' MW') + row('Confiança', it.conf + '%') + row('Detectado', it.data + ' às ' + String(it.hora).padStart(4, '0').replace(/(\d\d)(\d\d)/, '$1:$2') + ' UTC') + row('Satélite', it.sat === 'T' ? 'Terra' : it.sat === 'A' ? 'Aqua' : it.sat);
    else if (ST.sats[id]) h = '<small class="ck">Satélite</small><h3>' + esc(it.nome) + '</h3>' + row('Altitude', fmt(it.km, 0) + ' km') + row('Velocidade', fmt(it.vel * 3600, 0) + ' km/h') + row('Sobre', fmt(it.lat, 2) + ', ' + fmt(it.lon, 2)) + row('Número NORAD', it.norad) + '<a class="btn" href="https://celestrak.org/NORAD/elements/gp.php?CATNR=' + esc(it.norad) + '&FORMAT=tle" target="_blank" rel="noopener">Dados orbitais ↗</a>';
    else if (id === 'avioes') h = '<small class="ck" style="color:#ffd60a">Avião</small><h3>' + esc(it.voo || it.icao) + '</h3>' + row('Registro', esc(it.pais)) + row('Altitude', it.altm != null ? fmt(it.altm, 0) + ' m' : '') + row('Velocidade', it.vel != null ? fmt(it.vel * 3.6, 0) + ' km/h' : '') + row('Rumo', it.rumo != null ? fmt(it.rumo, 0) + '°' : '') + '<a class="btn" href="https://opensky-network.org/aircraft-profile?icao24=' + esc(it.icao) + '" target="_blank" rel="noopener">Ver na OpenSky ↗</a>';
    else if (['ciclones', 'vulcoes', 'enchentes'].includes(id)) h = '<small class="ck" style="color:' + it.color + '">' + esc(it.rot) + ' · alerta ' + esc(String(it.alerta).toLowerCase()) + '</small><h3>' + esc(it.nome || it.pais) + '</h3>' + row('País', esc(it.pais)) + row('Gravidade', esc(it.sev)) + row('Desde', it.de ? new Date(it.de).toLocaleDateString('pt-BR') : '') + (it.url ? '<a class="btn" href="' + esc(it.url) + '" target="_blank" rel="noopener">Relatório GDACS ↗</a>' : '');
    else if (id === 'radios') h = '<small class="ck" style="color:#c084fc">Rádio · ' + fmt(it.km, 0) + ' km</small><h3>' + esc(it.nome) + '</h3>' + row('Estilo', esc(String(it.tags || '').split(',').slice(0, 3).join(', '))) + '<div class="cbtns"><button class="btn hot" data-play="' + esc(it.url) + '" data-nome="' + esc(it.nome) + '">' + (ST.radio && ST.radio.url === it.url ? 'Parar' : 'Ouvir agora') + '</button>' + (it.site ? '<a class="btn" href="' + esc(it.site) + '" target="_blank" rel="noopener">Site ↗</a>' : '') + '</div>';
    else if (id === 'bicicletas') h = '<small class="ck" style="color:#34d399">' + esc(it.rede) + '</small><h3>' + esc(it.nome) + '</h3>' + row('Bicicletas livres', it.livres) + row('Vagas livres', it.vagas) + row('Atualizado', it.quando ? ago(new Date(it.quando).getTime()) : '');
    else if (id === 'fotos') h = '<small class="ck" style="color:#f472b6">Foto · Wikimedia Commons</small><h3>' + esc(it.nome) + '</h3>' + (it.img ? '<img class="cimg" alt="' + esc(it.nome) + '" src="' + esc(it.img) + '">' : '') + row('Autor', esc(it.autor)) + (it.url ? '<a class="btn" href="' + esc(it.url) + '" target="_blank" rel="noopener">Abrir a foto ↗</a>' : '');
    else if (['cameras', 'datacenters', 'energia', 'militar'].includes(id)) { const tg = it.tags || {}; h = '<small class="ck" style="color:' + it.color + '">' + esc(L[id].t) + '</small><h3>' + esc(it.nome || ({ cameras: 'Câmera sem nome', datacenters: 'Datacenter', energia: tg.waterway === 'dam' ? 'Represa' : 'Usina', militar: 'Área militar' }[id])) + '</h3>' + row('Tipo', esc(tg['plant:source'] || tg['generator:source'] || tg['surveillance:type'] || tg.military || tg.landuse || tg.telecom || tg.waterway || '')) + row('Operador', esc(tg.operator || '')) + row('Potência', esc(tg['plant:output:electricity'] || '')) + '<a class="btn" href="https://www.openstreetmap.org/' + esc(it.osm) + '" target="_blank" rel="noopener">Ver no OpenStreetMap ↗</a>'; }
    else if (id === 'agenda') h = '<small class="ck" style="color:#ff7a1a">Compromisso · ' + esc(it.hora) + '</small><h3>' + esc(it.nome) + '</h3>' + row('Local', esc(it.local));
    else if (id === 'minhacidade') { lugar({ lat: it.lat, lon: it.lon, nome: it.nome }); return; }
    card(h);
  }
  async function lugar(f, voar) {
    ST.focus = f; G.setFocus(f.lat, f.lon);
    if (voar !== false) G.flyTo(f.lat, f.lon, 190);
    paintPlace();
    GRUPOS.forEach(g => g.ls.forEach(id => { if (L[id].local && ST.on[id]) carregar(id, true); }));
    paintPanel();
    try { ST.data.local = J(await txt('local', { lat: f.lat, lon: f.lon })); } catch (e) { ST.data.local = null; }
    paintPlace();
  }
  const WMO = { 0: 'céu limpo', 1: 'quase limpo', 2: 'parcialmente nublado', 3: 'nublado', 45: 'neblina', 48: 'neblina', 51: 'garoa', 53: 'garoa', 55: 'garoa forte', 61: 'chuva fraca', 63: 'chuva', 65: 'chuva forte', 71: 'neve', 80: 'pancadas', 81: 'pancadas', 82: 'pancadas fortes', 95: 'trovoada', 96: 'trovoada com granizo', 99: 'trovoada com granizo' };
  function paintPlace() {
    const f = ST.focus; if (!f) return;
    const w = ST.data.local, cu = w && w.current, dy = w && w.daily;
    let h = '<small class="ck" style="color:#ff7a1a">Lugar</small><h3>' + esc(f.nome) + '</h3>' + (f.sub ? '<p class="csub">' + esc(f.sub) + '</p>' : '');
    if (cu) {
      const off = w.utc_offset_seconds || 0, local = new Date(Date.now() + off * 1000);
      h += '<div class="cwx"><b>' + fmt(cu.temperature_2m, 0) + '°</b><span>' + esc(WMO[cu.weather_code] || '') + '<br>sensação ' + fmt(cu.apparent_temperature, 0) + '° · umidade ' + fmt(cu.relative_humidity_2m, 0) + '%</span></div>' +
        row('Hora local', local.toISOString().slice(11, 16)) + (dy ? row('Hoje', fmt(dy.temperature_2m_min[0], 0) + '° a ' + fmt(dy.temperature_2m_max[0], 0) + '° · chuva ' + (dy.precipitation_probability_max[0] != null ? dy.precipitation_probability_max[0] + '%' : '–')) + row('Sol', String(dy.sunrise[0]).slice(11, 16) + ' → ' + String(dy.sunset[0]).slice(11, 16)) : '') + row('Vento', fmt(cu.wind_speed_10m, 0) + ' km/h');
    } else h += '<p class="csub">Carregando o tempo agora…</p>';
    const m = ST.data.mare;
    if (ST.on.mare && m) {
      const off = m.off || 0, nowLocal = new Date(Date.now() + off * 1000).toISOString().slice(0, 13);
      const i0 = Math.max(0, m.t.findIndex(t => t.slice(0, 13) === nowLocal));
      const hs = m.h.slice(i0, i0 + 25), ts = m.t.slice(i0, i0 + 25);
      const mn = Math.min(...hs.filter(v => v != null)), mx = Math.max(...hs.filter(v => v != null));
      const W = 260, H = 54, pts = hs.map((v, i) => (v == null ? null : [i / (hs.length - 1) * W, H - 6 - (v - mn) / ((mx - mn) || 1) * (H - 12)])).filter(Boolean);
      const ext = []; for (let i = 1; i < hs.length - 1; i++) { if (hs[i] > hs[i - 1] && hs[i] >= hs[i + 1]) ext.push('alta ' + ts[i].slice(11, 16)); if (hs[i] < hs[i - 1] && hs[i] <= hs[i + 1]) ext.push('baixa ' + ts[i].slice(11, 16)); }
      h += '<div class="ctide"><span>Maré nas próximas 24 h</span><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none"><path d="M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L') + '"/></svg><small>' + esc(ext.slice(0, 4).join(' · ') || 'sem picos no período') + ' · variação ' + fmt(mx - mn, 2) + ' m</small></div>';
    } else if (ST.on.mare && ST.st.mare === 'vazio') h += '<p class="csub">Sem maré aqui: o ponto não fica no mar.</p>';
    h += '<div class="cbtns"><button class="btn" data-perto>O que há por perto</button></div>';
    card(h);
  }

  /* busca */
  let sT = null, sRes = [];
  async function buscar(q) {
    q = String(q || '').trim(); if (!q) return [];
    const cep = q.replace(/\D/g, '');
    if (/^\d{5}-?\d{3}$/.test(q.trim()) || (cep.length === 8 && /^[\d\s.-]+$/.test(q))) {
      const v = J(await txt('cep', { cep }));
      if (v && !v.erro) { const qq = [v.logradouro, v.bairro, v.localidade, v.uf, 'Brasil'].filter(Boolean).join(', '); const r = J(await txt('busca', { q: qq })); const r2 = r.length ? r : J(await txt('busca', { q: [v.localidade, v.uf, 'Brasil'].join(', ') })); return r2.map(x => Object.assign(x, { _cep: v })); }
      return [];
    }
    return J(await txt('busca', { q }));
  }
  function nomeDe(r) { const a = r.address || {}; return r._cep ? [r._cep.logradouro, r._cep.bairro, r._cep.localidade + '/' + r._cep.uf].filter(Boolean).join(', ') : (r.name || String(r.display_name || '').split(',')[0]); }
  function subDe(r) { const a = r.address || {}; return r._cep ? 'CEP ' + r._cep.cep : [a.city || a.town || a.village || a.municipality, a.state, a.country].filter(Boolean).filter((x, i, s) => s.indexOf(x) === i).join(', '); }
  function escolher(r) {
    $('#olRes').hidden = true; $('#olQ').blur();
    lugar({ lat: +r.lat, lon: +r.lon, nome: nomeDe(r), sub: subDe(r), cc: ((r.address || {}).country_code || 'br').toUpperCase() });
  }

  /* ---------- montagem ---------- */
  async function boot() {
    if (booted) return; booted = true;
    try { G = O.createGlobe($('#olCanvas'), { onPick: pick, onGround: async ({ lat, lon }) => {
      G.setFocus(lat, lon);
      card('<small class="ck">Ponto</small><h3>' + fmt(lat, 3) + ', ' + fmt(lon, 3) + '</h3><p class="csub">Procurando o nome do lugar…</p>');
      try { const r = J(await txt('reverso', { lat, lon })); if (r && !r.error) lugar({ lat, lon, nome: nomeDe(r) || r.display_name, sub: subDe(r), cc: ((r.address || {}).country_code || '').toUpperCase() }, false); else card('<small class="ck">Ponto</small><h3>' + fmt(lat, 3) + ', ' + fmt(lon, 3) + '</h3><p class="csub">Mar aberto ou sem nome no mapa.</p>'); }
      catch (e) { lugar({ lat, lon, nome: fmt(lat, 3) + ', ' + fmt(lon, 3) }, false); }
    } }); }
    catch (e) {
      booted = false; console.warn('globo', e);
      $('#olBar').innerHTML = '<span class="olst">O 3D não abriu neste navegador. Feche outras abas pesadas ou ative a aceleração por hardware nas configurações do navegador e volte aqui.</span>';
      return;
    }
    paintRail(); paintBar();
    // contornos do mundo (arquivo próprio do ORION)
    try {
      const w = await (await fetch('vendor/countries-50m.json')).json();
      const tj = window.topojson;
      const land = tj.feature(w, w.objects.land);
      const borders = tj.mesh(w, w.objects.countries, (a, b) => a !== b);
      const coast = tj.mesh(w, w.objects.land);
      G.setGeo({ land: land.features ? land.features.map(f => f.geometry) : [land.geometry], borders: borders.coordinates, coast: coast.coordinates });
      const br = tj.feature(w, w.objects.countries).features.find(f => f.id === '076');
      if (br) brasil = br.geometry.type === 'Polygon' ? [br.geometry.coordinates] : br.geometry.coordinates;
    } catch (e) { console.warn('mapa base', e); }
    if (ST.mapa !== 'm_neon') mapa(ST.mapa);
    Object.keys(ST.on).forEach(id => { if (ST.on[id] && L[id] && !L[id].radio) carregar(id); });
    setInterval(() => { if (Object.keys(ST.sats).length && $('#scr-globe').classList.contains('on')) tickSats(); }, 1000);
    setInterval(paintBar, 30000);

    $('#olRail').addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (!b) return; ST.grupo = ST.grupo === b.dataset.g ? null : b.dataset.g; paintPanel(); });
    $('#olPanel').addEventListener('click', e => { if (e.target.closest('[data-close]')) { ST.grupo = null; paintPanel(); } if (e.target.id === 'olCitySave') { const v = $('#olCity').value.trim(); try { if (v) localStorage.setItem('orion-cidade', v); else localStorage.removeItem('orion-cidade'); } catch (er) { /* ok */ } ST.on.minhacidade = !!v; saveOn(); if (v) carregar('minhacidade', true); else desligar('minhacidade'); } });
    $('#olPanel').addEventListener('change', e => {
      const id = e.target.dataset.l; if (!id) return;
      if (L[id].radio) { mapa(id); return; }
      ST.on[id] = e.target.checked; saveOn();
      if (ST.on[id]) carregar(id); else desligar(id);
    });
    $('#olCard').addEventListener('click', e => {
      if (e.target.closest('[data-cclose]')) { card(null); G.setFocus(ST.focus ? ST.focus.lat : null, ST.focus ? ST.focus.lon : null); return; }
      if (e.target.closest('[data-perto]')) { ST.grupo = 'cid'; paintPanel(); return; }
      const pl = e.target.closest('[data-play]');
      if (pl) {
        if (ST.radio && ST.radio.url === pl.dataset.play) { ST.radio.a.pause(); ST.radio = null; pl.textContent = 'Ouvir agora'; paintRadio(); return; }
        if (ST.radio) ST.radio.a.pause();
        const a = new Audio(pl.dataset.play); a.play().then(() => { ST.radio = { a, url: pl.dataset.play, nome: pl.dataset.nome }; pl.textContent = 'Parar'; paintRadio(); }).catch(() => toast('Esta rádio não abriu no navegador. Tente outra.'));
      }
    });
    $('#olRadio').addEventListener('click', () => { if (ST.radio) { ST.radio.a.pause(); ST.radio = null; paintRadio(); } });
    const q = $('#olQ');
    q.addEventListener('input', () => {
      clearTimeout(sT); const v = q.value.trim();
      if (v.length < 3) { $('#olRes').hidden = true; return; }
      sT = setTimeout(async () => {
        try { sRes = await buscar(v); } catch (e) { sRes = []; }
        const R0 = $('#olRes'); R0.hidden = false;
        R0.innerHTML = sRes.length ? sRes.slice(0, 6).map((r, i) => '<button data-i="' + i + '"><b>' + esc(nomeDe(r)) + '</b><small>' + esc(subDe(r)) + '</small></button>').join('') : '<p>Nada encontrado para “' + esc(v) + '”.</p>';
      }, 450);
    });
    q.addEventListener('keydown', e => { if (e.key === 'Enter' && sRes[0]) { e.preventDefault(); escolher(sRes[0]); } if (e.key === 'Escape') { q.value = ''; $('#olRes').hidden = true; q.blur(); } });
    $('#olRes').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) escolher(sRes[+b.dataset.i]); });
    $('#olClear').onclick = () => { q.value = ''; $('#olRes').hidden = true; ST.focus = null; G.setFocus(null); card(null); paintPanel(); };
    $('#olZin').onclick = () => G.zoom(0.8); $('#olZout').onclick = () => G.zoom(1.25);
    $('#olHome').onclick = () => G.flyTo(-14, -52, 330);
    window.addEventListener('keydown', e => {
      if (!$('#scr-globe').classList.contains('on')) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (e.key === '/' && !/INPUT|TEXTAREA/.test(tag)) { e.preventDefault(); q.focus(); }
      if (e.key === 'Escape' && !/INPUT|TEXTAREA/.test(tag)) { if (ST.grupo) { ST.grupo = null; paintPanel(); } else card(null); }
    });
  }
  function paintRadio() { const b = $('#olRadio'); b.hidden = !ST.radio; if (ST.radio) b.innerHTML = '<i></i>' + esc(ST.radio.nome) + ' · parar'; }

  /* ---------- API para o ORION ---------- */
  const MAP_LAYER = { terremoto: 'terremotos', sismo: 'terremotos', queimada: 'queimadas', foco: 'queimadas', incendio: 'queimadas', satelite: 'visiveis', starlink: 'starlink', estacao: 'estacoes', iss: 'estacoes', aviao: 'avioes', aviões: 'avioes', voo: 'avioes', vento: 'vento', chuva: 'chuva', nuvem: 'nuvens', temperatura: 'temperatura', calor: 'temperatura', ciclone: 'ciclones', furacao: 'ciclones', vulcao: 'vulcoes', enchente: 'enchentes', mare: 'mare', radio: 'radios', bicicleta: 'bicicletas', foto: 'fotos', camera: 'cameras', datacenter: 'datacenters', usina: 'energia', represa: 'energia', militar: 'militar' };
  function waitLoaded(id, ms) { return new Promise(res => { const t0 = Date.now(); const iv = setInterval(() => { if (ST.st[id] !== 'carregando' || Date.now() - t0 > ms) { clearInterval(iv); res(ST.st[id]); } }, 200); }); }
  O.olho = {
    boot, visible(v) { if (G) G.setVisible(v); if (v) boot(); },
    async camada(word) {
      const w = String(word || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/s$/, '');
      const id = MAP_LAYER[w] || MAP_LAYER[w.replace(/e$/, '')] || Object.keys(L).find(k => k.startsWith(w.slice(0, 5)));
      if (!id || L[id].radio) return null;
      await boot();
      if (!ST.on[id]) { ST.on[id] = true; saveOn(); carregar(id); }
      ST.grupo = GRUPOS.find(g => g.ls.includes(id)).k; paintPanel();
      await waitLoaded(id, 25000);
      return resumo(id);
    },
    async ir(q) {
      await boot();
      const r = await buscar(q);
      if (!r.length) return 'Não encontrei “' + q + '” no mapa.';
      escolher(r[0]);
      return 'Mostrando ' + nomeDe(r[0]) + (subDe(r[0]) ? ', ' + subDe(r[0]) : '') + '.';
    },
    resumo,
  };
  function resumo(id) {
    const s = ST.st[id];
    if (s === 'erro') return 'A fonte de ' + L[id].t.toLowerCase() + ' não respondeu agora.';
    if (s === 'precisa') return 'Para ' + L[id].t.toLowerCase() + ' eu preciso de um lugar: diga, por exemplo, "mostre São Paulo no mapa".';
    if (id === 'terremotos' && ST.data.terremotos) { const m = ST.data.terremotos.max; return ST.n.terremotos + ' terremotos de magnitude 2,5 ou mais nas últimas 24 horas' + (m ? '. O maior foi de ' + fmt(m.mag, 1) + ', ' + m.lugar + ', ' + ago(m.quando) : '') + '.'; }
    if (id === 'queimadas' && ST.data.queimadas) return fmt(ST.data.queimadas.br) + ' focos de queimada no Brasil nas últimas 24 horas, de ' + fmt(ST.data.queimadas.total) + ' na América do Sul, pelos satélites da NASA.';
    if (ST.n[id] != null) return L[id].t + ': ' + fmt(ST.n[id]) + ' no mapa agora.';
    return L[id].t + ' no globo.';
  }
})();
