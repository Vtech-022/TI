/* ORION — sede 3D. Prédio da empresa numa cidade low-poly, andar em corte com a equipe
   trabalhando, e modo "Explorar" em terceira pessoa. Mesma API do escritório 2D. */
(function () {
  'use strict';
  const O = (window.O = window.O || {});
  if (!window.THREE) return;
  const T3 = window.THREE;
  const GW = 28, GH = 18, TAU = Math.PI * 2;
  const W2 = GW / 2, H2 = GH / 2;
  const wx = gx => gx - W2, wz = gy => gy - H2;

  /* ---------- planta aberta (estilo sede de agentes) ---------- */
  // pisos: retângulos em coordenadas de grade
  const ROOMS = [
    { id: 'aberto', nome: 'ESCRITÓRIO ABERTO', x0: 0, y0: 0, x1: 28, y1: 18, piso: 'wood' },
    { id: 'reuniao', nome: 'SALA DE REUNIÃO', x0: 0, y0: 0, x1: 11, y1: 7, piso: 'stone' },
    { id: 'lounge', nome: 'LOUNGE', x0: 0, y0: 7, x1: 11, y1: 12, piso: 'stone2' },
    { id: 'sala', nome: 'SUA SALA', x0: 0, y0: 12, x1: 6, y1: 18, piso: 'wood2' },
    { id: 'nucleo', nome: 'NÚCLEO', x0: 11, y0: 0, x1: 17, y1: 6, piso: 'stone' },
  ];
  // paredes: perímetro externo + divisórias de vidro da reunião e da sua sala
  const walls = new Set();
  for (let x = 0; x < GW; x++) { walls.add('H:' + x + ':0'); walls.add('H:' + x + ':' + GH); }
  for (let y = 0; y < GH; y++) { walls.add('V:0:' + y); walls.add('V:' + GW + ':' + y); }
  for (let y = 0; y < 7; y++) walls.add('V:11:' + y);
  for (let x = 0; x < 11; x++) walls.add('H:' + x + ':7');
  for (let x = 0; x < 6; x++) walls.add('H:' + x + ':12');
  for (let y = 12; y < 18; y++) walls.add('V:6:' + y);
  const DOORS = [['V', 11, 5], ['H', 9, 7], ['H', 3, 12], ['V', 6, 15], ['H', 13, 0], ['H', 14, 0]];
  for (const d of DOORS) walls.delete(d[0] + ':' + d[1] + ':' + d[2]);
  const blocked = new Uint8Array(GW * GH);
  const block = (x, y) => { if (x >= 0 && y >= 0 && x < GW && y < GH) blocked[y * GW + x] = 1; };
  const inGrid = (x, y) => x >= 0 && y >= 0 && x < GW && y < GH;

  // ilhas de 4 mesas: duas viradas para o sul, duas para o norte
  const PODS = [[19, 2], [23, 2], [13, 9], [18, 9], [23, 9], [13, 14], [18, 14], [23, 14], [7, 14]];
  const PODSEATS = [];
  for (const [x, r] of PODS) {
    PODSEATS.push({ seat: [x, r - 1], f: [0, 1], side: -1 }, { seat: [x + 2, r - 1], f: [0, 1], side: -1 });
    PODSEATS.push({ seat: [x, r + 2], f: [0, -1], side: 1 }, { seat: [x + 2, r + 2], f: [0, -1], side: 1 });
  }
  const ROSTER = O.ROSTER || [];
  const SEATS = { voce: { seat: [2, 15], f: [1, 0], side: -1 } };
  ROSTER.forEach((m, i) => { SEATS[m.id] = PODSEATS[i]; });
  const MEET = [];
  for (let x = 2; x <= 8; x++) { MEET.push({ x, y: 2, f: [0, 1], sit: true }); MEET.push({ x, y: 5, f: [0, -1], sit: true }); }
  const SPOTS = {
    entrega: [{ x: 3, y: 11, f: [0, 1] }, { x: 4, y: 11, f: [0, 1] }, { x: 2, y: 11, f: [0, 1] }, { x: 3, y: 10, f: [0, 1] }, { x: 4, y: 10, f: [0, 1] }, { x: 5, y: 11, f: [0, 1] }],
    reuniao: MEET,
    pausa: [{ x: 2, y: 9, f: [0, -1] }, { x: 3, y: 9, f: [0, -1] }, { x: 7, y: 9, f: [-1, 0] }, { x: 9, y: 10, f: [0, -1] }, { x: 10, y: 8, f: [-1, 0] }, { x: 16, y: 5, f: [-1, -1] }, { x: 11, y: 4, f: [1, 0] }, { x: 26, y: 6, f: [-1, 0] }, { x: 21, y: 12, f: [0, 1] }, { x: 16, y: 12, f: [0, -1] }],
  };
  const claimed = { entrega: {}, reuniao: {}, pausa: {} };
  const CORE = { x: 14, y: 3 };

  const STAFF = ROSTER.map(m => ({ id: m.id, nome: m.nome, cor: m.cor, pele: m.pele, cabelo: m.cabelo, longo: m.longo, lead: m.lead, apoio: m.lead ? 1 : 0, parte: m.parte }));
  STAFF.push({ id: 'voce', nome: 'Você', cor: '#FF7A1A', pele: '#D9A57C', cabelo: '#22180F', longo: 0, chefe: 1 });
  const staffById = {};

  /* ---------- caminho ---------- */
  function wallKey(x, y, nx, ny) {
    if (nx === x + 1) return 'V:' + (x + 1) + ':' + y;
    if (nx === x - 1) return 'V:' + x + ':' + y;
    if (ny === y + 1) return 'H:' + x + ':' + (y + 1);
    return 'H:' + x + ':' + y;
  }
  function pass(x, y, nx, ny, free) {
    if (!free && !inGrid(nx, ny)) return false;
    if (walls.has(wallKey(x, y, nx, ny))) return false;
    if (inGrid(nx, ny) && blocked[ny * GW + nx]) return false;
    if (free && (Math.abs(nx - W2) > 44 || Math.abs(ny - H2) > 34)) return false;
    return true;
  }
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  function findPath(sx, sy, gx, gy) {
    if (sx === gx && sy === gy) return [];
    if (!inGrid(sx, sy)) return null;
    const prev = new Int16Array(GW * GH).fill(-1), pd = new Int8Array(GW * GH).fill(-1);
    const q = [sy * GW + sx]; prev[sy * GW + sx] = sy * GW + sx;
    for (let h = 0; h < q.length; h++) {
      const cur = q[h], cx = cur % GW, cy = (cur / GW) | 0;
      if (cx === gx && cy === gy) break;
      const first = pd[cur];
      for (let k = 0; k < 4; k++) {
        const di = first >= 0 ? (first + k) % 4 : k;
        const nx = cx + DIRS[di][0], ny = cy + DIRS[di][1];
        if (!pass(cx, cy, nx, ny)) continue;
        const ni = ny * GW + nx;
        if (prev[ni] !== -1) continue;
        prev[ni] = cur; pd[ni] = di; q.push(ni);
      }
    }
    const gi = gy * GW + gx;
    if (prev[gi] === -1) return null;
    const out = [];
    for (let c = gi; c !== sy * GW + sx; c = prev[c]) out.push([(c % GW) + 0.5, ((c / GW) | 0) + 0.5]);
    return out.reverse();
  }

  /* ---------- materiais e texturas ---------- */
  const MAT = {};
  function mat(hex, o) {
    const k = hex + JSON.stringify(o || {});
    if (!MAT[k]) MAT[k] = new T3.MeshStandardMaterial(Object.assign({ color: hex, roughness: 0.78, metalness: 0.02, flatShading: true }, o || {}));
    return MAT[k];
  }
  function canvasTex(w, h, draw, rep) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    draw(g, w, h);
    // textura de dados (lida da CPU): funciona em qualquer GPU, inclusive sem aceleração
    const src = g.getImageData(0, 0, w, h).data, data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) data.set(src.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    const t = new T3.DataTexture(data, w, h, T3.RGBAFormat);
    t.magFilter = T3.LinearFilter; t.minFilter = T3.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.encoding = T3.sRGBEncoding; t.needsUpdate = true;
    t.wrapS = t.wrapT = T3.RepeatWrapping; if (rep) t.repeat.set(rep[0], rep[1]);
    t.anisotropy = 4;
    return t;
  }
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  function woodTex(base, dark) {
    return canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      for (let r = 0; r < 8; r++) {
        const y = r * 32;
        for (let x = (r % 2) * 64 - 64; x < w; x += 128) {
          g.fillStyle = 'rgba(0,0,0,' + (0.03 + rnd() * 0.07) + ')'; g.fillRect(x, y, 128, 32);
          g.fillStyle = dark; g.fillRect(x, y, 2, 32);
        }
        g.fillStyle = dark; g.fillRect(0, y, w, 2);
      }
    }, [1, 1]);
  }
  function stoneTex(base) {
    return canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(0,0,0,.08)'; g.lineWidth = 2;
      for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke(); }
      for (let i = 0; i < 400; i++) { g.fillStyle = 'rgba(0,0,0,' + rnd() * 0.04 + ')'; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
    }, [1, 1]);
  }
  function windowsTex(tint, lit) {
    return canvasTex(128, 128, (g, w, h) => {
      g.fillStyle = '#D9DEE3'; g.fillRect(0, 0, w, h);
      for (let y = 6; y < h; y += 32) for (let x = 6; x < w; x += 32) {
        g.fillStyle = rnd() < lit ? '#FFE9B0' : tint; g.fillRect(x, y, 22, 20);
        g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x, y, 22, 3);
      }
    }, [1, 1]);
  }

  /* =====================================================================
     criação
     ===================================================================== */
  O.createOffice3d = function (canvas) {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const renderer = new T3.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T3.PCFSoftShadowMap;
    renderer.outputEncoding = T3.sRGBEncoding;
    renderer.toneMapping = T3.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    const scene = new T3.Scene();
    scene.background = new T3.Color('#BCD8EC');
    scene.fog = new T3.Fog('#BCD8EC', 90, 210);
    const camera = new T3.PerspectiveCamera(38, 1, 0.1, 500);
    const api = { onPick: null, onView: null, onTap: null };

    scene.add(new T3.HemisphereLight('#E6F1FF', '#6B8A55', 0.85));
    const sun = new T3.DirectionalLight('#FFF4E0', 1.25);
    sun.position.set(-38, 60, 30); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 30, bottom: -30, near: 10, far: 160 });
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02;
    scene.add(sun);

    const box = (w, h, d, m, x, y, z, parent, shadow) => {
      const me = new T3.Mesh(new T3.BoxGeometry(w, h, d), m);
      me.position.set(x, y, z);
      if (shadow !== false) { me.castShadow = true; me.receiveShadow = true; }
      (parent || scene).add(me); return me;
    };

    /* ----- cidade ----- */
    const ground = new T3.Mesh(new T3.PlaneGeometry(600, 600), mat('#7DB85A'));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.32; ground.receiveShadow = true; scene.add(ground);
    const RX = 31, RZ = 23, RW = 5.2;
    const asphalt = mat('#3B4148'), walk = mat('#D2CEC6');
    // calçada interna e anel de rua
    box(2 * RX - RW, 0.06, 2 * RZ - RW, walk, 0, -0.29, 0, null, false).receiveShadow = true;
    const grassIn = new T3.Mesh(new T3.PlaneGeometry(2 * RX - RW - 2, 2 * RZ - RW - 2), mat('#86C262'));
    grassIn.rotation.x = -Math.PI / 2; grassIn.position.y = -0.255; grassIn.receiveShadow = true; scene.add(grassIn);
    for (const s of [-1, 1]) {
      box(2 * RX + RW, 0.05, RW, asphalt, 0, -0.29, s * RZ, null, false).receiveShadow = true;
      box(RW, 0.05, 2 * RZ + RW, asphalt, s * RX, -0.29, 0, null, false).receiveShadow = true;
      box(2 * RX + RW + 4, 0.08, 2, walk, 0, -0.28, s * (RZ + RW / 2 + 1), null, false).receiveShadow = true;
      box(2, 0.08, 2 * RZ + RW + 4, walk, s * (RX + RW / 2 + 1), -0.28, 0, null, false).receiveShadow = true;
    }
    const dash = mat('#F1EFE8');
    for (let x = -RX + 3; x < RX - 2; x += 4) for (const s of [-1, 1]) box(1.8, 0.02, 0.16, dash, x, -0.255, s * RZ, null, false);
    for (let z = -RZ + 3; z < RZ - 2; z += 4) for (const s of [-1, 1]) box(0.16, 0.02, 1.8, dash, s * RX, -0.255, z, null, false);
    // estacionamento e piscina
    box(10, 0.04, 12, mat('#5A6068'), 21.5, -0.24, 11, null, false).receiveShadow = true;
    for (let i = 0; i < 6; i++) box(0.12, 0.02, 3.6, dash, 17 + i * 1.8, -0.21, 8, null, false), box(0.12, 0.02, 3.6, dash, 17 + i * 1.8, -0.21, 14, null, false);
    box(9.2, 0.3, 5.6, mat('#EDEBE6'), 21.5, -0.15, -7.5);
    box(8, 0.06, 4.4, mat('#38B6E6', { roughness: 0.15, metalness: 0.1, flatShading: false }), 21.5, 0.02, -7.5, null, false);
    for (let i = 0; i < 3; i++) { box(0.7, 0.18, 1.7, mat('#F4F1EA'), 18.3 + i * 1.6, 0.09, -11.4); }
    // carros
    const CARS = [];
    const carCols = ['#E8463C', '#F2F2F2', '#2D3A4F', '#F2B134', '#3E7CC9', '#1E1E1E'];
    function car(col) {
      const g = new T3.Group();
      box(2.0, 0.55, 0.95, mat(col, { roughness: 0.35, metalness: 0.3 }), 0, 0.42, 0, g);
      box(1.1, 0.42, 0.85, mat('#2A3442', { roughness: 0.2, metalness: 0.4 }), -0.1, 0.88, 0, g);
      for (const sx of [-0.62, 0.62]) for (const sz of [-0.47, 0.47]) box(0.42, 0.42, 0.14, mat('#111'), sx, 0.2, sz, g, false);
      scene.add(g); return g;
    }
    for (let i = 0; i < 9; i++) { const c = car(carCols[i % carCols.length]); CARS.push({ g: c, t: i / 9, v: 0.012 + (i % 3) * 0.003, lane: i % 2 }); }
    for (let i = 0; i < 7; i++) { const c = car(carCols[(i + 2) % carCols.length]); c.position.set(17 + i * 1.8 - 0.9 + 0.9, -0.22, i % 2 ? 8.2 : 13.8); c.rotation.y = Math.PI / 2; }
    function carPos(t, lane) {
      const off = lane ? 1.25 : -1.25, ax = RX + off, az = RZ + off;
      const P = 2 * (2 * ax + 2 * az); let d = ((t % 1) + 1) % 1 * P;
      if (d < 2 * ax) return [-ax + d, -az, 0];
      d -= 2 * ax; if (d < 2 * az) return [ax, -az + d, Math.PI / 2];
      d -= 2 * az; if (d < 2 * ax) return [ax - d, az, Math.PI];
      d -= 2 * ax; return [-ax, az - d, -Math.PI / 2];
    }
    // árvores
    const trunkM = mat('#7A5233'), leafA = mat('#4E9B45'), leafB = mat('#62B157'), leafC = mat('#3E8A3E');
    const leafGeo = new T3.IcosahedronGeometry(1, 0), trunkGeo = new T3.CylinderGeometry(0.12, 0.16, 1, 6);
    function tree(x, z, s) {
      const t = new T3.Mesh(trunkGeo, trunkM); t.scale.set(s, s * 1.4, s); t.position.set(x, s * 0.7 - 0.3, z); t.castShadow = true; scene.add(t);
      const l = new T3.Mesh(leafGeo, [leafA, leafB, leafC][(rnd() * 3) | 0]); l.scale.set(s * 1.1, s * 1.25, s * 1.1); l.position.set(x, s * 2.1 - 0.3, z); l.rotation.y = rnd() * 3; l.castShadow = true; l.receiveShadow = true; scene.add(l);
    }
    const okTree = (x, z) => !(Math.abs(x) < 16.5 && Math.abs(z) < 11.5) && !(x > 15.5 && x < 27.5 && z > -11.5 && z < 18) && Math.abs(Math.abs(x) - RX) > RW && Math.abs(Math.abs(z) - RZ) > RW && !(Math.abs(x) < 2.4 && z < -10);
    for (let i = 0; i < 260; i++) {
      const x = (rnd() - 0.5) * 150, z = (rnd() - 0.5) * 120;
      if (!okTree(x, z)) continue;
      if (Math.abs(x) > RX + 4 || Math.abs(z) > RZ + 4) { if (rnd() < 0.55) continue; }
      tree(x, z, 0.8 + rnd() * 0.7);
    }
    for (let x = -26; x <= 26; x += 4.3) { tree(x, -RZ + 3.6, 0.9); tree(x, RZ - 3.6, 0.9); }
    // prédios vizinhos
    const lots = [];
    for (let x = -100; x <= 100; x += 15) for (let z = -90; z <= 90; z += 15) {
      if (Math.abs(x) < RX + 13 && Math.abs(z) < RZ + 13) continue;
      if (rnd() < 0.35) continue;
      lots.push([x + (rnd() - 0.5) * 3, z + (rnd() - 0.5) * 3]);
    }
    const tints = ['#7FA6C4', '#93B4CC', '#A8B7C2', '#6E8FAE'];
    for (const [x, z] of lots) {
      const h = 8 + Math.pow(rnd(), 1.6) * 32, w = 7 + rnd() * 5, d = 7 + rnd() * 5;
      const tex = windowsTex(tints[(rnd() * 4) | 0], 0.12); tex.repeat.set(Math.round(w / 3), Math.round(h / 3));
      const tex2 = tex.clone(); tex2.needsUpdate = true; tex2.repeat.set(Math.round(d / 3), Math.round(h / 3));
      const side = new T3.MeshStandardMaterial({ map: tex, roughness: 0.6 }), side2 = new T3.MeshStandardMaterial({ map: tex2, roughness: 0.6 }), roof = mat('#B7BCC1');
      const b = new T3.Mesh(new T3.BoxGeometry(w, h, d), [side2, side2, roof, roof, side, side]);
      b.position.set(x, h / 2 - 0.3, z); b.castShadow = true; b.receiveShadow = true; scene.add(b);
    }

    /* ----- prédio da empresa ----- */
    const bld = new T3.Group(); scene.add(bld);
    box(GW + 1.4, 0.34, GH + 1.4, mat('#E9E6E0'), 0, -0.17, 0, bld);
    box(5, 0.2, 3.2, mat('#D8D3CA'), 0, -0.2, -H2 - 2.2, bld);
    const FLOORS = {
      wood: new T3.MeshStandardMaterial({ map: woodTex('#C97A43', 'rgba(90,40,10,.35)'), roughness: 0.7 }),
      wood2: new T3.MeshStandardMaterial({ map: woodTex('#D98B52', 'rgba(90,40,10,.3)'), roughness: 0.7 }),
      stone: new T3.MeshStandardMaterial({ map: stoneTex('#E4E1DB'), roughness: 0.85 }),
      stone2: new T3.MeshStandardMaterial({ map: stoneTex('#D7D2C8'), roughness: 0.85 }),
    };
    for (const r of ROOMS) {
      const w = r.x1 - r.x0, d = r.y1 - r.y0;
      const m = FLOORS[r.piso].clone(); m.map = FLOORS[r.piso].map.clone(); m.map.needsUpdate = true; m.map.repeat.set(w / 4, d / 4);
      const f = new T3.Mesh(new T3.PlaneGeometry(w, d), m);
      f.rotation.x = -Math.PI / 2; f.position.set(wx((r.x0 + r.x1) / 2), 0.005, wz((r.y0 + r.y1) / 2)); f.receiveShadow = true; bld.add(f);
    }
    // paredes: internas brancas em corte, externas de vidro com montantes
    const wallM = mat('#F6F5F2'), capM = mat('#2B2F36'), frameM = mat('#3A3F47', { roughness: 0.4, metalness: 0.5 });
    const glassM = new T3.MeshStandardMaterial({ color: '#BFE4F5', transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0.2, depthWrite: false, side: T3.DoubleSide });
    const IH = 1.15, EH = 3.0;
    for (const k of walls) {
      const [t, xs, ys] = k.split(':'); const x = +xs, y = +ys;
      const ext = (t === 'H' && (y === 0 || y === GH)) || (t === 'V' && (x === 0 || x === GW));
      if (ext) {
        const g = t === 'H' ? box(1, EH, 0.06, glassM, wx(x + 0.5), EH / 2, wz(y), bld, false) : box(0.06, EH, 1, glassM, wx(x), EH / 2, wz(y + 0.5), bld, false);
        g.renderOrder = 2;
        if ((t === 'H' ? x : y) % 2 === 0) box(0.1, EH, 0.1, frameM, wx(x), EH / 2, wz(y), bld);
        if (t === 'H') { box(1.02, 0.12, 0.14, frameM, wx(x + 0.5), EH, wz(y), bld); box(1.02, 0.1, 0.14, frameM, wx(x + 0.5), 0.05, wz(y), bld); }
        else { box(0.14, 0.12, 1.02, frameM, wx(x), EH, wz(y + 0.5), bld); box(0.14, 0.1, 1.02, frameM, wx(x), 0.05, wz(y + 0.5), bld); }
      } else {
        const g = t === 'H' ? box(1, 2.6, 0.05, glassM, wx(x + 0.5), 1.3, wz(y), bld, false) : box(0.05, 2.6, 1, glassM, wx(x), 1.3, wz(y + 0.5), bld, false);
        g.renderOrder = 2;
        box(0.07, 2.6, 0.07, frameM, wx(x), 1.3, wz(y), bld);
        if (t === 'H') { box(1.02, 0.06, 0.08, frameM, wx(x + 0.5), 2.6, wz(y), bld); box(1.02, 0.06, 0.08, frameM, wx(x + 0.5), 0.03, wz(y), bld); }
        else { box(0.08, 0.06, 1.02, frameM, wx(x), 2.6, wz(y + 0.5), bld); box(0.08, 0.06, 1.02, frameM, wx(x), 0.03, wz(y + 0.5), bld); }
      }
    }
    box(0.12, EH, 0.12, frameM, wx(GW), EH / 2, wz(GH), bld); box(0.12, EH, 0.12, frameM, wx(GW), EH / 2, wz(0), bld);
    // andares superiores (somem ao aproximar)
    const upper = new T3.Group(); bld.add(upper);
    const upTex = windowsTex('#86AFCB', 0.18); upTex.repeat.set(14, 2);
    const upTex2 = upTex.clone(); upTex2.needsUpdate = true; upTex2.repeat.set(9, 2);
    const upMats = [new T3.MeshStandardMaterial({ map: upTex2, transparent: true }), new T3.MeshStandardMaterial({ map: upTex2, transparent: true }), new T3.MeshStandardMaterial({ color: '#C9CDD2', transparent: true }), new T3.MeshStandardMaterial({ color: '#C9CDD2', transparent: true }), new T3.MeshStandardMaterial({ map: upTex, transparent: true }), new T3.MeshStandardMaterial({ map: upTex, transparent: true })];
    const up = new T3.Mesh(new T3.BoxGeometry(GW + 0.6, 6.4, GH + 0.6), upMats);
    up.position.set(0, EH + 3.25, 0); up.castShadow = true; upper.add(up);
    const slabM = new T3.MeshStandardMaterial({ color: '#2B2F36', transparent: true });
    const slab = box(GW + 1.2, 0.25, GH + 1.2, slabM, 0, EH + 0.06, 0, upper); slab.castShadow = false;
    const roofBits = [];
    for (const [x, z, w, h, d] of [[-8, -3, 4, 1.4, 3], [6, 2, 3, 1, 3], [10, -4, 2, 2.2, 2]]) roofBits.push(box(w, h, d, new T3.MeshStandardMaterial({ color: '#AEB4BA', transparent: true }), x, EH + 6.45 + h / 2, z, upper));
    const brand = canvasTex(512, 96, (g, w, h) => { g.fillStyle = '#1E2229'; g.fillRect(0, 0, w, h); g.fillStyle = '#FFFFFF'; g.font = '700 58px Chakra Petch, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('O R I O N', w / 2, h / 2 + 3); });
    const sign = new T3.Mesh(new T3.PlaneGeometry(8, 1.5), new T3.MeshBasicMaterial({ map: brand, transparent: true }));
    sign.position.set(0, EH + 5.2, -H2 - 0.33); sign.rotation.y = Math.PI; upper.add(sign);
    const upMatsAll = upMats.concat([slabM, sign.material]).concat(roofBits.map(r => r.material));

    /* ----- mobiliário ----- */
    const screens = {};
    const deskTop = mat('#F5F4F1'), deskLeg = mat('#2A2D33'), chairM = mat('#24272D'), chairSeat = mat('#33373F');
    function chairAt(tile, f, col) {
      const g = new T3.Group(); g.position.set(wx(tile[0] + 0.5), 0, wz(tile[1] + 0.5)); g.rotation.y = Math.atan2(f[0], f[1]);
      box(0.08, 0.42, 0.08, chairM, 0, 0.21, 0, g);
      box(0.5, 0.04, 0.06, chairM, 0, 0.03, 0, g); box(0.06, 0.04, 0.5, chairM, 0, 0.03, 0, g);
      box(0.48, 0.08, 0.46, col ? mat(col) : chairSeat, 0, 0.46, 0, g);
      box(0.48, 0.55, 0.07, col ? mat(col) : chairSeat, 0, 0.78, -0.24, g);
      bld.add(g); return g;
    }
    function deskFor(id, s) {
      const f = s.f, p = [-f[1], f[0]];
      const A = [s.seat[0] + f[0], s.seat[1] + f[1]], B = [A[0] + p[0] * s.side, A[1] + p[1] * s.side];
      block(A[0], A[1]); block(B[0], B[1]);
      const g = new T3.Group();
      g.position.set(wx((A[0] + B[0]) / 2 + 0.5), 0, wz((A[1] + B[1]) / 2 + 0.5));
      g.rotation.y = Math.atan2(f[0], f[1]);
      // eixo local: +z = frente do agente (para onde ele olha), x = largura
      const side = (p[0] * s.side !== 0 ? p[0] * s.side : p[1] * s.side);
      void side;
      box(1.86, 0.05, 0.74, deskTop, 0, 0.75, 0.02, g);
      for (const sx of [-0.88, 0.88]) box(0.05, 0.73, 0.66, deskLeg, sx, 0.37, 0.02, g);
      box(1.7, 0.36, 0.03, deskLeg, 0, 0.5, 0.36, g);
      const scr = new T3.MeshStandardMaterial({ color: '#0D1622', emissive: '#2C8DFF', emissiveIntensity: 0.15, roughness: 0.3 });
      screens[id] = scr;
      box(0.06, 0.32, 0.06, deskLeg, 0, 0.93, 0.22, g);
      const mon = box(0.86, 0.5, 0.04, deskLeg, 0, 1.22, 0.24, g);
      const sm = new T3.Mesh(new T3.PlaneGeometry(0.8, 0.44), scr); sm.position.set(0, 1.22, 0.218); sm.rotation.y = Math.PI; g.add(sm);
      void mon;
      box(0.5, 0.02, 0.16, mat('#E2E4E8'), 0, 0.785, -0.1, g, false);
      box(0.08, 0.1, 0.08, mat(['#FFFFFF', '#FFFFFF', '#FFB547'][(rnd() * 3) | 0]), 0.62, 0.82, -0.05, g);
      if (rnd() < 0.6) { box(0.16, 0.14, 0.16, mat('#F0EEEA'), -0.7, 0.85, 0.15, g); const l = new T3.Mesh(leafGeo, leafB); l.scale.setScalar(0.17); l.position.set(-0.7, 1.02, 0.15); l.castShadow = true; g.add(l); }
      bld.add(g);
      chairAt(s.seat, f, id === 'voce' ? '#FFFFFF' : null);
    }
    for (const id in SEATS) deskFor(id, SEATS[id]);
    function plant(x, y, big) {
      block(x, y);
      const cx = wx(x + 0.5), cz = wz(y + 0.5), s = big ? 1.25 : 1;
      box(0.42 * s, 0.42 * s, 0.42 * s, mat('#ECE9E3'), cx, 0.21 * s, cz, bld);
      for (let i = 0; i < 3; i++) { const l = new T3.Mesh(leafGeo, [leafA, leafB, leafC][i]); l.scale.set(0.32 * s, 0.42 * s, 0.32 * s); l.position.set(cx + (i - 1) * 0.12, (0.65 + i * 0.2) * s, cz + ((i % 2) - 0.5) * 0.12); l.castShadow = true; bld.add(l); }
    }
    function shelf(t1, t2, f) {
      block(t1[0], t1[1]); block(t2[0], t2[1]);
      const g = new T3.Group(); g.position.set(wx((t1[0] + t2[0]) / 2 + 0.5), 0, wz((t1[1] + t2[1]) / 2 + 0.5)); g.rotation.y = Math.atan2(f[0], f[1]);
      const wd = mat('#8A5A34');
      box(1.9, 1.8, 0.05, wd, 0, 0.9, -0.38, g);
      for (const sx of [-0.93, 0.93]) box(0.05, 1.8, 0.4, wd, sx, 0.9, -0.2, g);
      for (let r = 0; r < 4; r++) {
        box(1.86, 0.04, 0.4, wd, 0, 0.05 + r * 0.45, -0.2, g);
        let x = -0.86;
        while (x < 0.8) { const w = 0.06 + rnd() * 0.07, h = 0.24 + rnd() * 0.14; if (rnd() > 0.15) box(w, h, 0.26, mat(['#F4F1EC', '#FF6A1A', '#2F6FDE', '#E8B04A', '#3A3A3A', '#3E9A4A', '#C2413B'][(rnd() * 7) | 0]), x + w / 2, 0.07 + r * 0.45 + h / 2, -0.2, g); x += w + 0.01; }
      }
      bld.add(g);
    }
    function sofa(t1, t2, f, col) {
      block(t1[0], t1[1]); block(t2[0], t2[1]);
      const g = new T3.Group(); g.position.set(wx((t1[0] + t2[0]) / 2 + 0.5), 0, wz((t1[1] + t2[1]) / 2 + 0.5)); g.rotation.y = Math.atan2(f[0], f[1]);
      const m = mat(col || '#9AA2AD');
      box(1.9, 0.4, 0.8, m, 0, 0.2, 0, g); box(1.9, 0.5, 0.2, m, 0, 0.55, -0.32, g);
      box(0.2, 0.3, 0.8, m, -0.85, 0.5, 0, g); box(0.2, 0.3, 0.8, m, 0.85, 0.5, 0, g);
      box(0.4, 0.3, 0.12, mat('#FFB547'), -0.4, 0.55, -0.18, g); box(0.4, 0.3, 0.12, mat('#FFFFFF'), 0.45, 0.55, -0.18, g);
      bld.add(g);
    }
    const leds = [];
    function rack(x, y) {
      block(x, y);
      const g = new T3.Group(); g.position.set(wx(x + 0.5), 0, wz(y + 0.5));
      box(0.8, 2, 0.8, mat('#1C1F25'), 0, 1, 0, g);
      for (let r = 0; r < 7; r++) { const m = new T3.MeshBasicMaterial({ color: r % 3 ? '#FFFFFF' : '#4BE3A8' }); leds.push(m); const l = new T3.Mesh(new T3.PlaneGeometry(0.5, 0.04), m); l.position.set(0, 0.3 + r * 0.24, 0.405); g.add(l); }
      bld.add(g);
    }
    function board(cx, cz, rotY, kind) {
      const g = new T3.Group(); g.position.set(cx, 0, cz); g.rotation.y = rotY;
      box(1.8, 1.1, 0.05, mat('#FFFFFF'), 0, 1.45, 0, g);
      if (kind === 'chart') for (let i = 0; i < 7; i++) { const h = 0.2 + rnd() * 0.6; box(0.14, h, 0.02, mat(i === 5 ? '#FF6A1A' : '#2F6FDE'), -0.6 + i * 0.2, 1.0 + h / 2, 0.035, g, false); }
      else for (let i = 0; i < 6; i++) box(0.3, 0.3, 0.02, mat(['#FFD15C', '#8FD3FF', '#FFB0C4'][i % 3]), -0.55 + (i % 3) * 0.55, 1.65 - ((i / 3) | 0) * 0.42, 0.035, g, false);
      bld.add(g);
    }
    for (let i = ROSTER.length; i < PODSEATS.length; i++) deskFor('vazio' + i, PODSEATS[i]);
    function tvAt(cx, cz, rotY, w, seedTxt) {
      const tex = canvasTex(512, 288, (g, W, H) => {
        g.fillStyle = '#0E1622'; g.fillRect(0, 0, W, H);
        g.fillStyle = '#FFFFFF'; g.font = '600 20px IBM Plex Mono, monospace'; g.fillText(seedTxt, 20, 34);
        for (let i = 0; i < 3; i++) { g.fillStyle = '#16233A'; g.fillRect(20 + i * 160, 50, 148, 70); g.fillStyle = '#FFFFFF'; g.font = '700 32px Manrope, sans-serif'; g.fillText(String((rnd() * 90 + 10) | 0) + (i === 2 ? '%' : ''), 32 + i * 160, 100); }
        for (let i = 0; i < 14; i++) { const h = 30 + rnd() * 110; g.fillStyle = i % 5 === 3 ? '#FF6A1A' : '#2F8DFF'; g.fillRect(24 + i * 33, H - 20 - h, 22, h); }
      });
      tex.encoding = T3.sRGBEncoding;
      const gr = new T3.Group(); gr.position.set(cx, 0, cz); gr.rotation.y = rotY;
      box(w + 0.12, w * 0.58, 0.08, mat('#111318'), 0, 1.7, 0, gr);
      const s = new T3.Mesh(new T3.PlaneGeometry(w, w * 0.5), new T3.MeshBasicMaterial({ map: tex })); s.position.set(0, 1.7, 0.045); gr.add(s);
      bld.add(gr);
    }
    // sala de reunião: mesa longa + TVs
    for (let x = 2; x <= 8; x++) for (let y = 3; y <= 4; y++) block(x, y);
    box(7.4, 0.07, 1.7, mat('#B4573C', { roughness: 0.5 }), wx(5.5), 0.76, wz(4), bld);
    for (const sx of [-3.2, 0, 3.2]) box(0.12, 0.72, 0.9, deskLeg, wx(5.5) + sx, 0.37, wz(4), bld);
    for (const m of MEET) chairAt([m.x, m.y], m.f);
    tvAt(wx(0.08), wz(4), Math.PI / 2, 2.6, 'ORION · OPERAÇÃO');
    tvAt(wx(5.5), wz(0.08), 0, 2.2, 'ENTREGAS DA SEMANA');
    plant(0, 0, 1); plant(10, 0, 1); plant(0, 6); plant(10, 6);
    // lounge
    sofa([0, 8], [0, 9], [1, 0], '#8C96A3'); sofa([5, 8], [6, 8], [0, 1], '#C46A3F');
    block(5, 9); box(0.9, 0.05, 0.6, deskTop, wx(5.5), 0.42, wz(9.5), bld); box(0.08, 0.4, 0.08, deskLeg, wx(5.5), 0.2, wz(9.5), bld);
    const rug = new T3.Mesh(new T3.PlaneGeometry(5, 3.4), mat('#E9D9C3', { flatShading: false })); rug.rotation.x = -Math.PI / 2; rug.position.set(wx(3.2), 0.012, wz(9.4)); rug.receiveShadow = true; bld.add(rug);
    block(7, 7); block(8, 7);
    box(2, 0.9, 0.62, mat('#2E3138'), wx(8), 0.45, wz(7.4), bld); box(2.04, 0.06, 0.66, mat('#F3F1ED'), wx(8), 0.93, wz(7.4), bld);
    box(0.32, 0.4, 0.3, mat('#1E1E1E'), wx(7.4), 1.16, wz(7.3), bld); box(0.08, 0.1, 0.08, mat('#FFFFFF'), wx(8.4), 1.01, wz(7.45), bld);
    plant(10, 11, 1); plant(0, 11); plant(6, 11);
    // sua sala
    shelf([0, 13], [1, 13], [0, 1]); plant(0, 17, 1); plant(5, 17); plant(5, 12);
    // escritório aberto
    tvAt(wx(25), wz(0.08), 0, 2.4, 'PROTOCOLOS ATIVOS');
    tvAt(wx(27.92), wz(12), -Math.PI / 2, 2.4, 'EQUIPE · AO VIVO');
    for (const [x, y] of [[17, 7], [22, 7], [12, 12], [17, 17], [12, 17], [27, 17], [27, 7], [22, 17], [11, 7]]) plant(x, y, (x + y) % 2);
    rack(11, 0); rack(12, 0); rack(16, 0);
    block(27, 13); box(0.8, 0.5, 0.8, mat('#2E3138'), wx(27.5), 0.25, wz(13.5), bld); box(0.7, 0.16, 0.6, mat('#EDEDED'), wx(27.5), 0.58, wz(13.5), bld);
    // núcleo ORION (pedestal ocupa 2x2)
    block(13, 2); block(14, 2); block(13, 3); block(14, 3);
    const coreG = new T3.Group(); coreG.position.set(wx(CORE.x), 0, wz(CORE.y)); bld.add(coreG);
    const ped = new T3.Mesh(new T3.CylinderGeometry(0.95, 1.05, 0.32, 8), mat('#2B2F36')); ped.position.y = 0.16; ped.castShadow = true; ped.receiveShadow = true; coreG.add(ped);
    const ringM = new T3.MeshBasicMaterial({ color: '#FFFFFF' });
    const ring = new T3.Mesh(new T3.TorusGeometry(0.72, 0.03, 6, 48), ringM); ring.rotation.x = Math.PI / 2; ring.position.y = 0.33; coreG.add(ring);
    const icoM = new T3.MeshBasicMaterial({ color: '#FFFFFF', wireframe: true });
    const ico = new T3.Mesh(new T3.IcosahedronGeometry(0.55, 1), icoM); ico.position.y = 1.7; coreG.add(ico);
    const orbM = new T3.MeshBasicMaterial({ color: '#BFF3FF', transparent: true, opacity: 0.85 });
    const orbIn = new T3.Mesh(new T3.IcosahedronGeometry(0.22, 2), orbM); orbIn.position.y = 1.7; coreG.add(orbIn);
    const halo = new T3.Mesh(new T3.TorusGeometry(0.95, 0.015, 4, 64), ringM); halo.position.y = 1.7; coreG.add(halo);
    const coreLight = new T3.PointLight('#FFB070', 1.2, 9, 2); coreLight.position.y = 1.8; coreG.add(coreLight);
    let coreState = 'idle';

    /* ----- pessoas ----- */
    const sphGeo = new T3.SphereGeometry(1, 18, 14), cylGeo = new T3.CylinderGeometry(1, 1, 1, 16);
    const hairCap = new T3.SphereGeometry(1, 18, 10, 0, TAU, 0, Math.PI * 0.56);
    function makePerson(a) {
      const g = new T3.Group();
      const hips = new T3.Group(); g.add(hips);
      const sm = hex => mat(hex, { flatShading: false, roughness: 0.62 });
      const shirt = sm(a.cor), skin = sm(a.pele), hair = sm(a.cabelo), pants = sm(a.chefe ? '#2D2622' : '#3A3F4B'), shoe = sm('#1B1B1B');
      const cyl = (rt, h, m, x, y, z, parent, rb) => { const me = new T3.Mesh(cylGeo, m); me.scale.set(rt, h, rb || rt); me.position.set(x, y, z); me.castShadow = true; parent.add(me); return me; };
      const sph = (r, m, x, y, z, parent, sx, sy, sz) => { const me = new T3.Mesh(sphGeo, m); me.scale.set(r * (sx || 1), r * (sy || 1), r * (sz || 1)); me.position.set(x, y, z); me.castShadow = true; parent.add(me); return me; };
      const leg = sx => {
        const th = new T3.Group(); th.position.set(sx, 0, 0); hips.add(th);
        cyl(0.085, 0.44, pants, 0, -0.2, 0, th);
        const sh = new T3.Group(); sh.position.y = -0.42; th.add(sh);
        cyl(0.075, 0.42, pants, 0, -0.19, 0, sh);
        sph(0.09, shoe, 0, -0.42, 0.05, sh, 1, 0.6, 1.5);
        return { th, sh };
      };
      const L = leg(-0.1), R = leg(0.1);
      sph(0.23, pants, 0, 0.04, 0, hips, 1, 0.45, 0.82);
      cyl(0.22, 0.46, shirt, 0, 0.27, 0, hips, 0.18);
      sph(0.22, shirt, 0, 0.5, 0, hips, 1.02, 0.5, 0.8);
      const arm = sx => {
        const sg = new T3.Group(); sg.position.set(sx, 0.48, 0); hips.add(sg);
        sph(0.075, shirt, 0, 0, 0, sg);
        cyl(0.065, 0.3, shirt, 0, -0.15, 0, sg);
        const fo = new T3.Group(); fo.position.y = -0.3; sg.add(fo);
        cyl(0.055, 0.26, skin, 0, -0.13, 0, fo);
        sph(0.065, skin, 0, -0.28, 0, fo);
        return { sg, fo };
      };
      const LA = arm(-0.27), RA = arm(0.27);
      const head = new T3.Group(); head.position.y = 0.64; hips.add(head);
      cyl(0.07, 0.1, skin, 0, 0, 0, head);
      sph(0.235, skin, 0, 0.2, 0, head, 1, 0.98, 0.96);
      const cap = new T3.Mesh(hairCap, hair); cap.scale.setScalar(0.25); cap.position.set(0, 0.215, -0.02); cap.rotation.x = -0.35; cap.castShadow = true; head.add(cap);
      if (a.longo) { sph(0.1, hair, 0, 0.36, -0.17, head); cyl(0.2, 0.26, hair, 0, 0.1, -0.08, head, 0.12); }
      const eye = sm('#1A1D24');
      sph(0.028, eye, -0.08, 0.22, 0.215, head); sph(0.028, eye, 0.08, 0.22, 0.215, head);
      sph(0.035, skin, 0, 0.17, 0.235, head);
      if (a.chefe) { cyl(0.05, 0.08, sm('#FFFFFF'), 0, 0.5, 0, head); }
      const doc = box(0.26, 0.02, 0.34, mat('#FFFFFF'), 0, -0.3, 0.12, RA.fo); doc.visible = false;
      g.traverse(o => { if (o.isMesh) o.userData.id = a.id; });
      if (a.apoio) g.scale.setScalar(0.96);
      bld.add(g);
      return { g, hips, L, R, LA, RA, head, doc };
    }
    STAFF.forEach((a, i) => {
      const s = SEATS[a.id];
      Object.assign(a, {
        x: s.seat[0] + 0.5, y: s.seat[1] + 0.5, dir: Math.atan2(s.f[1], s.f[0]), dirT: null,
        mode: 'sit', act: 'idle', atSeat: true, path: null, walk: 0, t: i * 1.7, seed: i * 2.39,
        speed: 2.4 + (i % 3) * 0.2, seat: s, chairF: s.f, bubble: null, progress: null, hold: null, amb: null,
      });
      a.m = makePerson(a);
      staffById[a.id] = a;
    });

    /* ----- etiquetas (HTML sobre o canvas) ----- */
    const host = canvas.parentElement;
    const layer = document.createElement('div'); layer.className = 'tags3d'; host.appendChild(layer);
    for (const a of STAFF) {
      const el = document.createElement('div'); el.className = 'tag3d' + (a.apoio ? ' sub' : '');
      el.innerHTML = '<div class="bub" hidden><span></span><i class="pb"><b></b></i></div><div class="nm"><i style="background:' + a.cor + '"></i>' + a.nome.toUpperCase() + '</div>';
      layer.appendChild(el); a.el = el; a.elB = el.querySelector('.bub'); a.elT = el.querySelector('.bub span'); a.elP = el.querySelector('.pb'); a.elPb = el.querySelector('.pb b');
    }
    const walkHint = document.createElement('div'); walkHint.className = 'walkhint'; walkHint.hidden = true;
    walkHint.innerHTML = '<b>Modo explorar</b> W A S D ou setas para andar · arraste para olhar · <kbd>Esc</kbd> sai';
    host.appendChild(walkHint);

    /* ----- lógica de agentes ----- */
    const lerpA = (a, b, t) => { const d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * t; };
    function arrive(a) {
      a.path = null; a.mode = a.arrSit ? 'sit' : 'stand'; a.dirT = a.arrDir; a.atSeat = !!a.arrSeat;
      if (a.arrSit) a.chairF = a.arrF;
      const cb = a.onArrive; a.onArrive = null; if (cb) cb(a);
    }
    function sendTo(a, x, y, f, sit, isSeat, cb) {
      const path = findPath(Math.floor(a.x), Math.floor(a.y), x, y);
      a.arrSit = !!sit; a.arrDir = Math.atan2(f[1], f[0]); a.arrSeat = !!isSeat; a.arrF = f;
      a.onArrive = cb || null; a.atSeat = false;
      if (path === null) { a.x = x + 0.5; a.y = y + 0.5; a.dir = a.arrDir; arrive(a); return; }
      if (!path.length) { arrive(a); return; }
      a.path = path; a.mode = 'walk';
    }
    function release(a) { for (const g in claimed) for (const i in claimed[g]) if (claimed[g][i] === a.id) delete claimed[g][i]; }
    function goSeat(id, cb) {
      const a = staffById[id]; if (!a || (a === player && walking)) return;
      release(a); a.amb = null; a.hold = null;
      sendTo(a, a.seat.seat[0], a.seat.seat[1], a.seat.f, true, true, cb);
    }
    function goSpot(id, group, cb) {
      const a = staffById[id]; if (!a) return false;
      const list = SPOTS[group]; let pick = -1;
      for (let i = 0; i < list.length; i++) if (claimed[group][i] === a.id) pick = i;
      if (pick < 0) {
        const free = []; for (let i = 0; i < list.length; i++) if (!claimed[group][i]) free.push(i);
        if (!free.length) return false;
        pick = group === 'pausa' ? free[(Math.random() * free.length) | 0] : free[0];
      }
      release(a); claimed[group][pick] = a.id;
      const sp = list[pick];
      sendTo(a, sp.x, sp.y, sp.f, !!sp.sit, false, cb);
      return true;
    }
    let ambientOn = true, nextAmb = 6;
    function step(dt) {
      for (const a of STAFF) {
        a.t += dt;
        if (a === player && walking) continue;
        if (a.path && a.path.length) {
          const tg = a.path[0], dx = tg[0] - a.x, dy = tg[1] - a.y, d = Math.hypot(dx, dy), sl = a.speed * dt;
          if (d <= sl) { a.x = tg[0]; a.y = tg[1]; a.walk += d; a.path.shift(); if (!a.path.length) arrive(a); }
          else { a.x += (dx / d) * sl; a.y += (dy / d) * sl; a.walk += sl; a.dir = lerpA(a.dir, Math.atan2(dy, dx), 1 - Math.pow(0.0004, dt)); }
        } else if (a.dirT != null) a.dir = lerpA(a.dir, a.dirT, 1 - Math.pow(0.002, dt));
      }
      for (const a of STAFF) {
        if (!a.apoio || a.own) continue;
        const L = staffById[a.lead], busy = L.act === 'work' || L.act === 'meet';
        if (busy && a.act !== 'work') { a.act = 'work'; if (a.amb || !a.atSeat) goSeat(a.id); a.bubble = { text: a.parte, kind: 'work', until: performance.now() + 9e5 }; a.progress = -1; }
        else if (!busy && a.act === 'work') { a.act = 'idle'; a.bubble = null; a.progress = null; }
      }
      if (ambientOn && !reduce) {
        nextAmb -= dt;
        if (nextAmb <= 0) {
          nextAmb = 3 + Math.random() * 5;
          const idle = STAFF.filter(a => !a.chefe && a.act === 'idle' && a.atSeat && a.mode === 'sit' && !a.amb);
          if (idle.length && STAFF.filter(a => a.amb).length < 4) {
            const a = idle[(Math.random() * idle.length) | 0]; a.amb = true;
            if (!goSpot(a.id, 'pausa', () => setTimeout(() => { if (a.amb && a.act === 'idle') goSeat(a.id); }, 4500 + Math.random() * 5000))) a.amb = null;
          }
        }
      }
    }
    function pose(a, dt) {
      const m = a.m, sit = a.mode === 'sit', walk = a.mode === 'walk' || (a === player && walking && moving);
      let px = wx(a.x), pz = wz(a.y);
      if (sit) { px -= a.chairF[0] * 0.08; pz -= a.chairF[1] * 0.08; }
      m.g.position.set(px, 0, pz);
      m.g.rotation.y = Math.atan2(Math.cos(a.dir), Math.sin(a.dir));
      const k = 1 - Math.pow(0.0001, dt), sw = walk ? Math.sin(a.walk * 4.4) : 0;
      const set = (o, v) => { o.rotation.x += (v - o.rotation.x) * k; };
      if (sit) {
        m.hips.position.y += (0.5 - m.hips.position.y) * k;
        set(m.L.th, -1.5); set(m.R.th, -1.5); set(m.L.sh, 1.5); set(m.R.sh, 1.5);
      } else {
        m.hips.position.y += (0.9 + (walk ? Math.abs(Math.cos(a.walk * 4.4)) * 0.03 : 0) - m.hips.position.y) * k;
        set(m.L.th, sw * 0.6); set(m.R.th, -sw * 0.6); set(m.L.sh, walk ? Math.max(0, -sw) * 0.7 : 0); set(m.R.sh, walk ? Math.max(0, sw) * 0.7 : 0);
      }
      const typing = sit && a.act === 'work' && a.atSeat;
      if (typing) {
        set(m.LA.sg, -0.55 + Math.sin(a.t * 14) * 0.05); set(m.RA.sg, -0.55 + Math.sin(a.t * 14 + 2) * 0.05);
        set(m.LA.fo, -0.9); set(m.RA.fo, -0.9);
      } else if (a.hold) {
        set(m.LA.sg, -sw * 0.5); set(m.LA.fo, 0); set(m.RA.sg, -0.9); set(m.RA.fo, -0.6);
      } else if (a.act === 'meet' && !walk) {
        set(m.LA.sg, -0.25 + Math.sin(a.t * 3) * 0.25); set(m.RA.sg, -0.4); set(m.LA.fo, -0.8); set(m.RA.fo, -0.4);
      } else {
        set(m.LA.sg, -sw * 0.55); set(m.RA.sg, sw * 0.55); set(m.LA.fo, walk ? -0.25 : -0.08); set(m.RA.fo, walk ? -0.25 : -0.08);
      }
      m.head.rotation.y = typing ? Math.sin(a.t * 0.7) * 0.15 : 0;
      m.doc.visible = !!a.hold;
    }

    /* ----- câmera orbital própria ----- */
    const cam = { target: new T3.Vector3(0, 0, 2), r: 88, theta: 0.72, phi: 1.02, tTarget: new T3.Vector3(0, 0.4, 1), tR: 88, tTheta: 0.72, tPhi: 1.02, mode: '3d' };
    const VIEWS = {
      cidade: { r: 92, phi: 1.0, target: [0, 0, 2] },
      '3d': { r: 31, phi: 0.78, target: [0.5, 0.4, 0.8] },
      planta: { r: 34, phi: 0.07, target: [0, 0, 0.3] },
    };
    let introT = reduce ? 0 : 1.6;
    function view(mode) {
      if (walking) setWalk(false);
      const v = VIEWS[mode] || VIEWS['3d'];
      cam.mode = mode; cam.tR = v.r; cam.tPhi = v.phi; cam.tTarget.set(v.target[0], v.target[1], v.target[2]);
      if (mode === 'planta') cam.tTheta = Math.round(cam.tTheta / (Math.PI / 2)) * (Math.PI / 2);
      introT = 0;
      if (api.onView) api.onView(mode);
    }

    /* ----- modo explorar ----- */
    let walking = false, moving = false, yaw = 0;
    const player = staffById.voce;
    const keys = {};
    function setWalk(on) {
      if (on === walking) return;
      walking = on; walkHint.hidden = !on; keys.w = keys.a = keys.s = keys.d = false;
      if (on) {
        release(player); player.path = null; player.mode = 'stand'; player.atSeat = false;
        player.x = 8.5; player.y = 10.5; player.dir = 0; yaw = 0;
        cam.mode = 'walk'; introT = 0;
      } else {
        cam.mode = '3d'; view('3d');
        player.x = player.seat.seat[0] + 0.5; player.y = player.seat.seat[1] + 0.5; player.mode = 'sit'; player.atSeat = true; player.dir = Math.atan2(player.seat.f[1], player.seat.f[0]); player.chairF = player.seat.f;
      }
      if (api.onView) api.onView(on ? 'walk' : cam.mode);
    }
    const KEYMAP = { KeyW: 'w', ArrowUp: 'w', KeyS: 's', ArrowDown: 's', KeyA: 'a', ArrowLeft: 'a', KeyD: 'd', ArrowRight: 'd' };
    window.addEventListener('keydown', e => {
      if (!walking) return;
      if (e.key === 'Escape') { setWalk(false); return; }
      const k = KEYMAP[e.code]; if (!k) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (/INPUT|TEXTAREA/.test(tag)) return;
      keys[k] = true; e.preventDefault(); e.stopPropagation();
    }, true);
    window.addEventListener('keyup', e => { const k = KEYMAP[e.code]; if (k) keys[k] = false; }, true);
    function walkStep(dt) {
      const fw = (keys.w ? 1 : 0) - (keys.s ? 1 : 0), st = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);
      moving = !!(fw || st);
      if (!moving) return;
      // yaw = direção da câmera no plano (grade: x = cos, y = sin)
      const fx = Math.cos(yaw), fy = Math.sin(yaw), rx = -fy, ry = fx;
      let vx = fx * fw + rx * st, vy = fy * fw + ry * st; const n = Math.hypot(vx, vy); vx /= n; vy /= n;
      const sp = 3.2 * dt;
      const tryMove = (nx, ny) => {
        const R = 0.22;
        const ox = Math.floor(player.x), oy = Math.floor(player.y);
        for (const [cx, cy] of [[nx + Math.sign(nx - player.x) * R, ny + Math.sign(ny - player.y) * R]]) {
          const tx = Math.floor(cx), ty = Math.floor(cy);
          if (tx !== ox && !pass(ox, oy, tx, oy, true)) return false;
          if (ty !== oy && !pass(ox, oy, ox, ty, true)) return false;
        }
        return true;
      };
      if (tryMove(player.x + vx * sp, player.y)) player.x += vx * sp;
      if (tryMove(player.x, player.y + vy * sp)) player.y += vy * sp;
      player.walk += sp; player.dir = lerpA(player.dir, Math.atan2(vy, vx), 1 - Math.pow(0.0005, dt));
    }

    /* ----- entrada ----- */
    let drag = null;
    const ray = new T3.Raycaster(), ndc = new T3.Vector2();
    function pick(mx, my) {
      const r = canvas.getBoundingClientRect();
      ndc.set((mx / r.width) * 2 - 1, -(my / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObjects(STAFF.map(a => a.m.g), true);
      for (const h of hits) { const id = h.object.userData.id; if (id && !(walking && id === 'voce')) return id; }
      // etiquetas também valem como alvo
      let best = null, bd = 26;
      for (const a of STAFF) { if (!a.sx) continue; const d = Math.hypot(a.sx - mx, a.sy - my); if (d < bd) { bd = d; best = a.id; } }
      return best;
    }
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, mx: 0, pan: e.shiftKey || e.button === 2 || e.button === 1 }; });
    canvas.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.mx += Math.abs(dx) + Math.abs(dy);
      if (drag.mx < 4) return;
      canvas.style.cursor = 'grabbing';
      if (walking) { yaw += dx * 0.006; return; }
      introT = 0;
      if (drag.pan) {
        const s = cam.r * 0.0016, c = Math.cos(cam.theta), sn = Math.sin(cam.theta);
        cam.tTarget.x -= (dx * c - dy * sn) * s; cam.tTarget.z -= (-dx * sn - dy * c) * s;
      } else {
        cam.tTheta -= dx * 0.005; cam.theta = cam.tTheta;
        cam.tPhi = Math.max(0.06, Math.min(1.36, cam.tPhi - dy * 0.004)); cam.phi = cam.tPhi;
      }
    });
    canvas.addEventListener('pointerup', e => {
      const r = canvas.getBoundingClientRect();
      if (drag && drag.mx < 5) {
        const id = pick(e.clientX - r.left, e.clientY - r.top);
        selected = id || null;
        if (api.onPick) api.onPick(selected);
        if (api.onTap && !(walking && !id)) api.onTap(id || null);
      }
      drag = null; canvas.style.cursor = walking ? 'move' : 'grab';
    });
    canvas.addEventListener('pointercancel', () => { drag = null; });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('wheel', e => { e.preventDefault(); if (walking) return; introT = 0; cam.tR = Math.max(9, Math.min(150, cam.tR * Math.exp(e.deltaY * 0.0012))); }, { passive: false });
    canvas.addEventListener('dblclick', () => api.reset());

    /* ----- quadro ----- */
    let selected = null, W = 300, H = 300, last = 0, T = 0, dead = false, upAlpha = 1;
    const v3 = new T3.Vector3();
    function resize() {
      const r = canvas.getBoundingClientRect(); W = Math.max(50, r.width); H = Math.max(50, r.height);
      renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
    }
    function tags(now) {
      const far = !walking && cam.r > 60;
      for (const a of STAFF) {
        const el = a.el;
        if (far || (walking && a === player)) { el.style.display = 'none'; a.sx = 0; continue; }
        v3.set(wx(a.x), a.mode === 'sit' ? 1.55 : 1.95, wz(a.y)).project(camera);
        if (v3.z > 1 || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1) { el.style.display = 'none'; a.sx = 0; continue; }
        const sx = (v3.x + 1) / 2 * W, sy = (1 - v3.y) / 2 * H;
        a.sx = sx; a.sy = sy + 18;
        el.style.display = ''; el.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px) translate(-50%,-100%)';
        el.classList.toggle('sel', selected === a.id);
        el.style.zIndex = String(1000 - Math.round(v3.z * 900));
        const b = a.bubble;
        if (b && now < b.until) {
          if (a.elB.hidden) a.elB.hidden = false;
          if (a.elT.textContent !== b.text) a.elT.textContent = b.text;
          a.elB.className = 'bub ' + (b.kind || 'talk');
          a.elP.style.display = a.progress != null ? '' : 'none';
          if (a.progress != null) { a.elP.classList.toggle('ind', a.progress < 0); a.elPb.style.width = a.progress < 0 ? '' : Math.round(Math.min(1, a.progress) * 100) + '%'; }
        } else if (!a.elB.hidden) { a.elB.hidden = true; if (b) a.bubble = null; }
      }
    }
    function frame(now) {
      if (dead) return;
      requestAnimationFrame(frame);
      if (document.hidden || W < 60) { last = now; return; }
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; T += dt;
      step(dt);
      if (walking) walkStep(dt);
      for (const a of STAFF) pose(a, dt);
      for (const id in screens) {
        const a = staffById[id]; if (!a) { screens[id].emissiveIntensity = 0.05; continue; }
        const on = a.mode === 'sit' && a.atSeat;
        const target = on && a.act === 'work' ? 1.1 + Math.sin(T * 8 + a.seed) * 0.12 : on ? 0.45 : 0.08;
        screens[id].emissiveIntensity += (target - screens[id].emissiveIntensity) * 0.1;
      }
      for (let i = 0; i < leds.length; i++) leds[i].color.set(Math.sin(T * (2 + (i % 5)) + i * 7) > 0.1 ? (i % 3 ? '#FFFFFF' : '#4BE3A8') : '#16303A');
      const lvl = O.coreLevel || 0;
      ico.rotation.y += dt * (coreState === 'thinking' ? 2.2 : 0.6); ico.rotation.x += dt * 0.3;
      ico.position.y = orbIn.position.y = halo.position.y = 1.7 + Math.sin(T * 1.4) * 0.06;
      halo.rotation.x = Math.PI / 2 + Math.sin(T * 0.8) * 0.4; halo.rotation.y = T * 0.6;
      orbIn.scale.setScalar(1 + lvl * 0.6);
      const cc = coreState === 'listening' ? '#FF7A1A' : '#FFFFFF';
      icoM.color.set(cc); coreLight.intensity = 1.1 + lvl * 2.5 + (coreState === 'thinking' ? Math.sin(T * 9) * 0.4 : 0);
      for (const c of CARS) { c.t += c.v * dt * (c.lane ? 1 : -1); const p = carPos(c.t, c.lane); c.g.position.set(p[0], -0.22, p[1]); c.g.rotation.y = -p[2] + (c.lane ? 0 : Math.PI); }
      // câmera
      if (walking) {
        const px = wx(player.x), pz = wz(player.y);
        const back = 3.4, hgt = 2.1;
        const cx = px - Math.cos(yaw) * back, cz = pz - Math.sin(yaw) * back;
        camera.position.lerp(v3.set(cx, hgt, cz), 1 - Math.pow(0.0005, dt));
        camera.lookAt(px + Math.cos(yaw) * 2, 1.3, pz + Math.sin(yaw) * 2);
      } else {
        if (introT > 0) { introT -= dt; if (introT <= 0) view('3d'); }
        const e = 1 - Math.pow(0.02, dt);
        cam.r += (cam.tR - cam.r) * e; cam.phi += (cam.tPhi - cam.phi) * e; cam.theta += (cam.tTheta - cam.theta) * e; cam.target.lerp(cam.tTarget, e);
        if (!drag && !reduce && cam.mode === 'cidade') cam.tTheta += dt * 0.03;
        const sp = Math.sin(cam.phi);
        camera.position.set(cam.target.x + cam.r * sp * Math.sin(cam.theta), cam.target.y + cam.r * Math.cos(cam.phi), cam.target.z + cam.r * sp * Math.cos(cam.theta));
        camera.lookAt(cam.target);
      }
      // andares superiores: visíveis só de longe
      const want = !walking && cam.r > 58 ? 1 : 0;
      upAlpha += (want - upAlpha) * (1 - Math.pow(0.005, dt));
      upper.visible = upAlpha > 0.02;
      for (const m of upMatsAll) m.opacity = upAlpha;
      renderer.render(scene, camera);
      tags(performance.now());
    }
    resize();
    if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas); else window.addEventListener('resize', resize);
    requestAnimationFrame(frame);

    Object.assign(api, {
      staff: STAFF, rooms: ROOMS, is3d: true,
      get: id => staffById[id],
      goSeat, goSpot,
      release: id => { const a = staffById[id]; if (a) release(a); },
      setAct(id, act) { const a = staffById[id]; if (a) { a.act = act; a.own = act !== 'idle'; if (act !== 'idle') a.amb = null; } },
      say(id, text, kind, ms) { const a = staffById[id]; if (a) a.bubble = { text: String(text).slice(0, 40), kind: kind || 'talk', until: performance.now() + (ms || 4000) }; },
      hush(id) { const a = staffById[id]; if (a) { a.bubble = null; a.progress = null; } },
      setProgress(id, p) { const a = staffById[id]; if (a) a.progress = p; },
      hold(id, what) { const a = staffById[id]; if (a) a.hold = what || null; },
      view, mode: () => (walking ? 'walk' : cam.mode),
      walk: on => setWalk(on == null ? !walking : !!on),
      rotate(dir) { cam.tTheta += dir * Math.PI / 4; introT = 0; },
      zoomBy(f) { cam.tR = Math.max(9, Math.min(150, cam.tR / f)); introT = 0; },
      reset() { view(cam.mode === 'cidade' ? 'cidade' : '3d'); },
      select(id) { selected = id; },
      setCore(st) { coreState = st; },
      ambient(on) { ambientOn = on; },
      destroy() { dead = true; renderer.dispose(); },
    });
    return api;
  };
})();
