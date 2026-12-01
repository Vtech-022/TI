/* ORION — planta viva.
   Mundo em grade (1 quadro = 1 m), câmera ortográfica com giro (theta) e inclinação (phi):
   phi = 0 é a planta baixa; phi > 0 levanta a maquete. Tudo é desenhado com prismas. */
(function () {
  'use strict';
  const O = (window.O = window.O || {});
  const GW = 28, GH = 18, WALL_H = 0.62, WT = 0.07, TAU = Math.PI * 2;

  /* ---------- cor ---------- */
  const NAVY = [3, 7, 12];
  const shadeCache = new Map();
  function shade(col, f) {
    const q = Math.max(0, Math.min(16, Math.round(f * 16)));
    let arr = shadeCache.get(col);
    if (!arr) { arr = new Array(17); shadeCache.set(col, arr); }
    if (!arr[q]) {
      const n = parseInt(col.slice(1), 16), k = q / 16;
      const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
      arr[q] = 'rgb(' + Math.round(NAVY[0] + (r - NAVY[0]) * k) + ',' + Math.round(NAVY[1] + (g - NAVY[1]) * k) + ',' + Math.round(NAVY[2] + (b - NAVY[2]) * k) + ')';
    }
    return arr[q];
  }

  /* ---------- planta ---------- */
  const ROOMS = [
    { id: 'gabinete',   n: '01', nome: 'GABINETE',              x0: 0,  y0: 0,  x1: 8,  y1: 6,  tint: '#16202B' },
    { id: 'sala',       n: '02', nome: 'SUA SALA',              x0: 0,  y0: 6,  x1: 8,  y1: 12, tint: '#1C2733' },
    { id: 'nucleo',     n: '03', nome: 'NÚCLEO',                x0: 8,  y0: 0,  x1: 20, y1: 12, tint: '#1A2430' },
    { id: 'dados',      n: '04', nome: 'LABORATÓRIO DE DADOS',  x0: 20, y0: 0,  x1: 28, y1: 6,  tint: '#16202B' },
    { id: 'estudio',    n: '05', nome: 'ESTÚDIO WEB',           x0: 20, y0: 6,  x1: 28, y1: 12, tint: '#141D27' },
    { id: 'copa',       n: '06', nome: 'COPA',                  x0: 0,  y0: 12, x1: 6,  y1: 18, tint: '#1E2935' },
    { id: 'conteudo',   n: '07', nome: 'CONTEÚDO E PESQUISA',   x0: 6,  y0: 12, x1: 13, y1: 18, tint: '#16202B' },
    { id: 'estrategia', n: '08', nome: 'ESTRATÉGIA',            x0: 13, y0: 12, x1: 21, y1: 18, tint: '#1C2733' },
    { id: 'qualidade',  n: '09', nome: 'QUALIDADE E AUTOMAÇÃO', x0: 21, y0: 12, x1: 28, y1: 18, tint: '#141D27' },
  ];
  const DOORS = [
    ['V', 8, 3], ['V', 8, 9], ['V', 20, 3], ['V', 20, 9], ['H', 10, 12], ['H', 16, 12], ['H', 3, 12],
    ['V', 6, 15], ['V', 21, 15], ['H', 24, 12], ['H', 4, 6], ['H', 24, 6], ['H', 13, 0], ['H', 14, 0],
  ];
  const walls = new Set();
  for (const r of ROOMS) {
    for (let x = r.x0; x < r.x1; x++) { walls.add('H:' + x + ':' + r.y0); walls.add('H:' + x + ':' + r.y1); }
    for (let y = r.y0; y < r.y1; y++) { walls.add('V:' + r.x0 + ':' + y); walls.add('V:' + r.x1 + ':' + y); }
  }
  for (const d of DOORS) walls.delete(d[0] + ':' + d[1] + ':' + d[2]);

  const blocked = new Uint8Array(GW * GH);
  const block = (x, y) => { blocked[y * GW + x] = 1; };
  const objs = [];
  const staticChairs = [];

  /* ---------- construtores de peças ---------- */
  function abox(x0, y0, x1, y1, z0, z1, col, face) {
    return { q: [x0, y0, x1, y0, x1, y1, x0, y1], z0, z1, col, face };
  }
  // caixa orientada: a = ao longo de f (frente), b = ao longo de p (90° de f)
  function fbox(c, f, a0, a1, b0, b1, z0, z1, col, face) {
    const px = -f[1], py = f[0];
    const P = (a, b) => [c[0] + f[0] * a + px * b, c[1] + f[1] * a + py * b];
    const p0 = P(a0, b0), p1 = P(a1, b0), p2 = P(a1, b1), p3 = P(a0, b1);
    return { q: [p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]], z0, z1, col, face };
  }
  function addObj(parts, cx, cy, extra) {
    const o = Object.assign({ parts, cx, cy }, extra || {});
    objs.push(o);
    return o;
  }
  function chairParts(c, f, col) {
    return [
      fbox(c, f, -0.05, 0.05, -0.05, 0.05, 0, 0.2, '#3A3A3A'),
      fbox(c, f, -0.2, 0.2, -0.2, 0.2, 0.2, 0.27, col || '#262626'),
      fbox(c, f, -0.27, -0.2, -0.2, 0.2, 0.27, 0.66, col || '#262626'),
    ];
  }
  function chair(tile, f, col) {
    const c = [tile[0] + 0.5, tile[1] + 0.5];
    const o = addObj(chairParts(c, f, col), c[0], c[1], { chairKey: tile[0] + ':' + tile[1] });
    staticChairs.push(o);
  }

  /* ---------- pinturas de face ---------- */
  function qp(q, u, v) {
    const ax = q[0] + (q[2] - q[0]) * u, ay = q[1] + (q[3] - q[1]) * u;
    const bx = q[6] + (q[4] - q[6]) * u, by = q[7] + (q[5] - q[7]) * u;
    return [ax + (bx - ax) * v, ay + (by - ay) * v];
  }
  function fq(ctx, q, u0, v0, u1, v1, style) {
    const a = qp(q, u0, v0), b = qp(q, u1, v0), c = qp(q, u1, v1), d = qp(q, u0, v1);
    ctx.fillStyle = style;
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.closePath(); ctx.fill();
  }
  function paintScreen(ctx, q, face, t) {
    const a = face.owner ? staffById[face.owner] : null;
    const on = a && a.mode === 'sit' && a.atSeat;
    if (on && a.act === 'work') {
      fq(ctx, q, 0.07, 0.1, 0.93, 0.9, 'rgba(90,175,255,' + (0.86 + 0.12 * Math.sin(t * 9 + a.seed)).toFixed(2) + ')');
      for (let i = 0; i < 4; i++) {
        const v = 0.2 + ((i * 0.19 + t * 0.35 + a.seed) % 0.68);
        fq(ctx, q, 0.16, v, 0.3 + ((i * 37 + a.seed * 10) % 50) / 100, v + 0.05, 'rgba(255,255,255,.75)');
      }
    } else if (on) {
      fq(ctx, q, 0.07, 0.1, 0.93, 0.9, a.act === 'wait' ? 'rgba(255,200,61,.35)' : 'rgba(77,163,255,.85)');
    } else {
      fq(ctx, q, 0.07, 0.1, 0.93, 0.9, 'rgba(30,34,44,.95)');
    }
  }
  const BOOKS = ['#F4F1EC', '#6FE3FF', '#2F6FDE', '#E8B04A', '#3A3A3A', '#FFFFFF', '#3E9A4A'];
  function paintBooks(ctx, q) {
    for (let row = 0; row < 3; row++) {
      const v0 = 0.08 + row * 0.31;
      fq(ctx, q, 0.04, v0, 0.96, v0 + 0.24, 'rgba(60,38,20,.55)');
      for (let i = 0; i < 12; i++) {
        if ((i * 7 + row * 3) % 5 === 0) continue;
        const u = 0.06 + i * 0.074;
        fq(ctx, q, u, v0 + 0.03 + ((i + row) % 3) * 0.02, u + 0.058, v0 + 0.24, BOOKS[(i + row * 2) % BOOKS.length]);
      }
    }
  }
  function paintChart(ctx, q, face, t) {
    fq(ctx, q, 0.03, 0.05, 0.97, 0.95, 'rgba(255,255,255,.96)');
    for (let i = 0; i < 9; i++) {
      const h = 0.18 + 0.5 * Math.abs(Math.sin(i * 1.7 + t * 0.25));
      fq(ctx, q, 0.09 + i * 0.094, 0.88 - h, 0.09 + i * 0.094 + 0.062, 0.88, i === 6 ? '#6FE3FF' : '#3D8BFF');
    }
    fq(ctx, q, 0.08, 0.88, 0.92, 0.9, 'rgba(244,248,255,.7)');
  }
  function paintNotes(ctx, q) {
    fq(ctx, q, 0.03, 0.05, 0.97, 0.95, '#F2F6FF');
    const cols = ['#6FE3FF', '#4DA3FF', '#6FE3FF', '#3D8BFF', '#6FE3FF', '#4DA3FF'];
    for (let i = 0; i < 6; i++) {
      const u = 0.1 + (i % 3) * 0.29, v = 0.14 + ((i / 3) | 0) * 0.4;
      fq(ctx, q, u, v, u + 0.17, v + 0.26, cols[i]);
    }
  }
  function paintLeds(ctx, q, face, t) {
    for (let r = 0; r < 6; r++) {
      fq(ctx, q, 0.12, 0.08 + r * 0.15, 0.88, 0.08 + r * 0.15 + 0.1, 'rgba(40,40,40,.95)');
      for (let i = 0; i < 4; i++) {
        const on = Math.sin(t * (2 + ((r * 5 + i * 3) % 7)) + r * 9 + i * 4) > 0.2;
        if (!on) continue;
        const u = 0.2 + i * 0.16;
        fq(ctx, q, u, 0.11 + r * 0.15, u + 0.07, 0.15 + r * 0.15, (r + i) % 4 === 0 ? '#6FE3FF' : '#4DA3FF');
      }
    }
  }
  function paintEyes(ctx, q) {
    fq(ctx, q, 0.22, 0.42, 0.36, 0.6, 'rgba(10,18,44,.92)');
    fq(ctx, q, 0.64, 0.42, 0.78, 0.6, 'rgba(10,18,44,.92)');
  }
  function paintLamp(ctx, q, face, t) {
    fq(ctx, q, 0.25, 0.2, 0.75, 0.6, Math.sin(t * 3) > -0.4 ? '#6FE3FF' : 'rgba(111,227,255,.4)');
  }

  /* ---------- mobiliário ---------- */
  function desk(seat, f, side, owner, deco) {
    const A = [seat[0] + f[0], seat[1] + f[1]], p = [-f[1], f[0]];
    const B = [A[0] + p[0] * side, A[1] + p[1] * side];
    block(A[0], A[1]); block(B[0], B[1]);
    const c = [A[0] + 0.5, A[1] + 0.5];
    const b0 = side > 0 ? -0.42 : -1.42, b1 = side > 0 ? 1.42 : 0.42;
    const parts = [
      fbox(c, f, -0.3, 0.36, b0 + 0.04, b0 + 0.12, 0, 0.4, '#2E2E2E'),
      fbox(c, f, -0.3, 0.36, b1 - 0.12, b1 - 0.04, 0, 0.4, '#2E2E2E'),
      fbox(c, f, 0.3, 0.36, b0 + 0.12, b1 - 0.12, 0.1, 0.4, '#3A3A3A'),
      fbox(c, f, -0.36, 0.4, b0, b1, 0.4, 0.46, '#F2F6FF'),
      fbox(c, f, 0.15, 0.25, -0.06, 0.06, 0.46, 0.52, '#2A2A2A'),
      fbox(c, f, 0.17, 0.23, -0.29, 0.29, 0.5, 0.88, '#1E1E1E', { edge: 3, paint: paintScreen, owner }),
      fbox(c, f, -0.24, -0.1, -0.2, 0.14, 0.46, 0.475, '#D8D4CE'),
    ];
    const bc = side > 0 ? 1 : -1;
    if (deco === 'planta') {
      parts.push(fbox(c, f, 0.04, 0.24, bc - 0.1, bc + 0.1, 0.46, 0.58, '#F4F1EC'));
      parts.push(fbox(c, f, 0, 0.28, bc - 0.14, bc + 0.14, 0.58, 0.76, '#3E9A4A'));
      parts.push(fbox(c, f, 0.07, 0.21, bc - 0.07, bc + 0.07, 0.76, 0.88, '#5DBB5F'));
    } else if (deco === 'papeis') {
      parts.push(fbox(c, f, -0.2, 0.12, bc - 0.2, bc + 0.12, 0.46, 0.5, '#FFFFFF'));
      parts.push(fbox(c, f, -0.14, 0.16, bc - 0.12, bc + 0.2, 0.5, 0.53, '#FAFAF8'));
      parts.push(fbox(c, f, 0.2, 0.3, bc + 0.18, bc + 0.28, 0.46, 0.58, '#6FE3FF'));
    } else if (deco === 'luminaria') {
      parts.push(fbox(c, f, 0.12, 0.26, bc - 0.07, bc + 0.07, 0.46, 0.5, '#2A2A2A'));
      parts.push(fbox(c, f, 0.17, 0.21, bc - 0.02, bc + 0.02, 0.5, 0.82, '#2A2A2A'));
      parts.push(fbox(c, f, 0.02, 0.24, bc - 0.09, bc + 0.09, 0.82, 0.9, '#6FE3FF'));
    } else if (deco === 'tablet') {
      parts.push(fbox(c, f, -0.22, 0.14, bc - 0.24, bc + 0.2, 0.46, 0.49, '#202020'));
      parts.push(fbox(c, f, -0.18, 0.1, bc - 0.2, bc + 0.16, 0.49, 0.5, '#4DA3FF'));
    } else {
      parts.push(fbox(c, f, 0.02, 0.14, bc - 0.06, bc + 0.06, 0.46, 0.58, '#FFFFFF'));
      parts.push(fbox(c, f, -0.2, 0.0, bc - 0.24, bc - 0.02, 0.46, 0.49, '#FAFAF8'));
    }
    addObj(parts, (A[0] + B[0]) / 2 + 0.5, (A[1] + B[1]) / 2 + 0.5);
    chair(seat, f);
  }
  function plant(x, y) {
    block(x, y);
    const cx = x + 0.5, cy = y + 0.5;
    addObj([
      abox(cx - 0.16, cy - 0.16, cx + 0.16, cy + 0.16, 0, 0.26, '#F4F1EC'),
      abox(cx - 0.25, cy - 0.25, cx + 0.25, cy + 0.25, 0.26, 0.52, '#3E9A4A'),
      abox(cx - 0.18, cy - 0.18, cx + 0.18, cy + 0.18, 0.52, 0.76, '#55B157'),
      abox(cx - 0.1, cy - 0.1, cx + 0.1, cy + 0.1, 0.76, 0.96, '#7CCB6E'),
    ], cx, cy);
  }
  function shelf(t1, t2, f) {
    block(t1[0], t1[1]); block(t2[0], t2[1]);
    const c = [(t1[0] + t2[0]) / 2 + 0.5, (t1[1] + t2[1]) / 2 + 0.5];
    addObj([fbox(c, f, -0.44, -0.02, -0.96, 0.96, 0, 1.16, '#8A5A34', { edge: 1, paint: paintBooks })], c[0], c[1]);
  }
  function sofa(t1, t2, f, col) {
    block(t1[0], t1[1]); block(t2[0], t2[1]);
    const c = [(t1[0] + t2[0]) / 2 + 0.5, (t1[1] + t2[1]) / 2 + 0.5];
    addObj([
      fbox(c, f, -0.24, 0.32, -0.92, 0.92, 0, 0.26, col || '#C9C4BD'),
      fbox(c, f, -0.44, -0.24, -0.92, 0.92, 0, 0.62, col || '#B5AFA7'),
      fbox(c, f, -0.24, 0.32, -0.96, -0.8, 0.26, 0.42, '#B5AFA7'),
      fbox(c, f, -0.24, 0.32, 0.8, 0.96, 0.26, 0.42, '#B5AFA7'),
      fbox(c, f, -0.1, 0.2, -0.5, -0.1, 0.26, 0.34, '#6FE3FF'),
    ], c[0], c[1]);
  }
  function panel(c, f, paint, w) {
    addObj([fbox(c, f, -0.42, -0.35, -(w || 0.9), w || 0.9, 0.3, 1.18, '#FAFAF8', { edge: 1, paint })], c[0] - f[0] * 0.38, c[1] - f[1] * 0.38);
  }
  function rack(x, y) {
    block(x, y);
    const c = [x + 0.5, y + 0.5];
    addObj([fbox(c, [0, 1], -0.4, 0.3, -0.42, 0.42, 0, 1.3, '#1E1E1E', { edge: 1, paint: paintLeds })], c[0], c[1]);
  }

  // mesas e cadeiras da equipe
  const SEATS = {
    lia:   { seat: [2, 1],   f: [0, -1], side: 1,  deco: 'papeis' },
    dante: { seat: [21, 1],  f: [0, -1], side: 1,  deco: 'caneca' },
    iris:  { seat: [25, 1],  f: [0, -1], side: 1,  deco: 'tablet' },
    teo:   { seat: [22, 10], f: [0, 1],  side: -1, deco: 'caneca' },
    nina:  { seat: [26, 10], f: [0, 1],  side: -1, deco: 'tablet' },
    maya:  { seat: [7, 16],  f: [0, 1],  side: -1, deco: 'papeis' },
    hugo:  { seat: [10, 16], f: [0, 1],  side: -1, deco: 'planta' },
    otto:  { seat: [13, 16], f: [0, 1],  side: 1,  deco: 'luminaria' },
    vera:  { seat: [22, 16], f: [0, 1],  side: -1, deco: 'papeis' },
    caio:  { seat: [25, 16], f: [0, 1],  side: -1, deco: 'luminaria' },
    voce:  { seat: [2, 8],   f: [1, 0],  side: 1,  deco: 'luminaria' },
  };
  for (const id in SEATS) { const s = SEATS[id]; desk(s.seat, s.f, s.side, id, s.deco); }

  // demais móveis
  shelf([5, 0], [6, 0], [0, 1]); plant(0, 0); plant(7, 0);
  shelf([5, 6], [6, 6], [0, 1]); plant(0, 6); plant(7, 11); sofa([0, 10], [0, 11], [1, 0]);
  rack(9, 0); rack(10, 0); rack(17, 0); rack(18, 0); plant(8, 11); plant(19, 11);
  plant(27, 5); plant(23, 0); panel([27.5, 3.0], [-1, 0], paintChart);
  plant(20, 6); sofa([27, 7], [27, 8], [-1, 0]); panel([22.0, 6.5], [0, 1], paintNotes);
  shelf([7, 12], [8, 12], [0, 1]); shelf([12, 13], [12, 14], [-1, 0]);
  panel([20.0, 12.5], [0, 1], paintNotes); plant(20, 17);
  // estação de impressão / inspeção (qualidade)
  block(27, 13);
  addObj([abox(27.1, 13.1, 27.9, 13.9, 0, 0.5, '#2E2E2E'), abox(27.16, 13.2, 27.84, 13.8, 0.5, 0.66, '#F2F6FF'), abox(27.3, 13.3, 27.7, 13.7, 0.66, 0.7, '#6FE3FF')], 27.5, 13.5);
  // copa: geladeira, bancada, máquina de café, sofá
  block(0, 17); addObj([abox(0.1, 17.1, 0.9, 17.9, 0, 1.2, '#FAFAF8'), abox(0.1, 17.1, 0.9, 17.9, 1.2, 1.24, '#F2F6FF')], 0.5, 17.5);
  block(1, 17); block(2, 17); block(3, 17);
  addObj([
    abox(1.02, 17.34, 3.98, 17.94, 0, 0.46, '#2E2E2E'),
    abox(1.0, 17.3, 4.0, 17.96, 0.46, 0.52, '#F2F6FF'),
    fbox([1.5, 17.62], [0, -1], -0.2, 0.14, -0.22, 0.22, 0.52, 0.92, '#202020', { edge: 1, paint: paintLamp }),
    abox(2.5, 17.5, 2.62, 17.62, 0.52, 0.62, '#FFFFFF'),
    abox(2.8, 17.56, 2.92, 17.68, 0.52, 0.62, '#6FE3FF'),
    abox(3.3, 17.46, 3.7, 17.8, 0.52, 0.56, '#FAFAF8'),
  ], 2.5, 17.62);
  sofa([0, 13], [0, 14], [1, 0], '#C9C4BD'); plant(5, 17);
  block(4, 14); addObj([abox(4.34, 14.34, 4.66, 14.66, 0, 0.34, '#2E2E2E'), abox(4.12, 14.12, 4.88, 14.88, 0.34, 0.4, '#F2F6FF')], 4.5, 14.5);
  // mesa de reunião (estratégia)
  for (let x = 16; x <= 18; x++) for (let y = 14; y <= 15; y++) block(x, y);
  addObj([abox(16.5, 14.5, 18.5, 15.5, 0, 0.38, '#6B4426'), abox(16.1, 14.16, 18.9, 15.84, 0.38, 0.45, '#A8693A'), abox(17.2, 14.8, 17.8, 15.2, 0.45, 0.47, '#6FE3FF')], 17.5, 15);
  const MEET = [];
  for (let x = 16; x <= 18; x++) { MEET.push({ x, y: 13, f: [0, 1], sit: true }); chair([x, 13], [0, 1]); }
  for (let x = 16; x <= 18; x++) { MEET.push({ x, y: 16, f: [0, -1], sit: true }); chair([x, 16], [0, -1]); }
  // núcleo ORION (pedestal ocupa 2x2)
  block(13, 5); block(14, 5); block(13, 6); block(14, 6);
  const CORE = { x: 14, y: 6 };

  const SPOTS = {
    entrega: [{ x: 4, y: 8, f: [-1, 0] }, { x: 4, y: 9, f: [-1, 0] }, { x: 5, y: 8, f: [-1, 0] }, { x: 5, y: 9, f: [-1, 0] }, { x: 4, y: 7, f: [-1, 0] }, { x: 5, y: 10, f: [-1, 0] }],
    reuniao: MEET,
    pausa: [
      { x: 1, y: 16, f: [0, 1] }, { x: 2, y: 16, f: [0, 1] }, { x: 3, y: 16, f: [0, 1] }, { x: 1, y: 13, f: [-1, 0] },
      { x: 8, y: 13, f: [0, -1] }, { x: 26, y: 2, f: [1, 0] }, { x: 21, y: 7, f: [0, -1] }, { x: 12, y: 7, f: [1, -0.6] }, { x: 15, y: 8, f: [-0.5, -1] },
    ],
  };
  const claimed = { entrega: {}, reuniao: {}, pausa: {} };

  // paredes como objetos (um prisma por aresta)
  for (const k of walls) {
    const [t, xs, ys] = k.split(':'); const x = +xs, y = +ys;
    if (t === 'H') addObj([abox(x - WT, y - WT, x + 1 + WT, y + WT, 0, WALL_H, '#FFFFFF')], x + 0.5, y, { wall: 1 });
    else addObj([abox(x - WT, y - WT, x + WT, y + 1 + WT, 0, WALL_H, '#FFFFFF')], x, y + 0.5, { wall: 1 });
  }

  /* ---------- equipe (visual) ---------- */
  const STAFF = [
    { id: 'lia',   nome: 'Lia',   cor: '#FF8A5B', pele: '#E9B48D', cabelo: '#3B241A', longo: 1 },
    { id: 'teo',   nome: 'Teo',   cor: '#3D8BFF', pele: '#C98F62', cabelo: '#1A1F33', longo: 0 },
    { id: 'nina',  nome: 'Nina',  cor: '#B28DFF', pele: '#F0C7A6', cabelo: '#F0C24A', longo: 1 },
    { id: 'dante', nome: 'Dante', cor: '#2DD4BF', pele: '#8A5A3C', cabelo: '#15161C', longo: 0 },
    { id: 'iris',  nome: 'Íris',  cor: '#8AD1FF', pele: '#DBA880', cabelo: '#7A2E1D', longo: 1 },
    { id: 'caio',  nome: 'Caio',  cor: '#B8E05A', pele: '#E9B48D', cabelo: '#5A3A22', longo: 0 },
    { id: 'maya',  nome: 'Maya',  cor: '#FF7FA3', pele: '#A9714C', cabelo: '#20141A', longo: 1 },
    { id: 'hugo',  nome: 'Hugo',  cor: '#E8C89A', pele: '#F0C7A6', cabelo: '#8C8FA3', longo: 0 },
    { id: 'otto',  nome: 'Otto',  cor: '#9FB3C8', pele: '#C98F62', cabelo: '#2B2F45', longo: 0 },
    { id: 'vera',  nome: 'Vera',  cor: '#FF5C6C', pele: '#E9B48D', cabelo: '#111421', longo: 1 },
    { id: 'voce',  nome: 'Você',  cor: '#6FE3FF', pele: '#D9A57C', cabelo: '#22180F', longo: 0, chefe: 1 },
  ];
  const staffById = {};
  STAFF.forEach((a, i) => {
    const s = SEATS[a.id];
    Object.assign(a, {
      x: s.seat[0] + 0.5, y: s.seat[1] + 0.5, dir: Math.atan2(s.f[1], s.f[0]), dirT: null,
      mode: 'sit', act: 'idle', atSeat: true, path: null, walk: 0, t: i * 1.7, seed: i * 2.39,
      speed: 2.5 + (i % 3) * 0.2, seat: s, chair: { c: [s.seat[0] + 0.5, s.seat[1] + 0.5], f: s.f, key: s.seat[0] + ':' + s.seat[1] },
      bubble: null, progress: null, sx: 0, sy: 0, hold: null, amb: null,
    });
    staffById[a.id] = a;
  });

  /* ---------- caminho (busca em largura na grade) ---------- */
  function pass(x, y, nx, ny) {
    if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) return false;
    if (blocked[ny * GW + nx]) return false;
    if (nx === x + 1) return !walls.has('V:' + (x + 1) + ':' + y);
    if (nx === x - 1) return !walls.has('V:' + x + ':' + y);
    if (ny === y + 1) return !walls.has('H:' + x + ':' + (y + 1));
    return !walls.has('H:' + x + ':' + y);
  }
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  function findPath(sx, sy, gx, gy) {
    if (sx === gx && sy === gy) return [];
    const prev = new Int16Array(GW * GH).fill(-1);
    const pd = new Int8Array(GW * GH).fill(-1);
    const queue = [sy * GW + sx]; prev[sy * GW + sx] = sy * GW + sx;
    for (let h = 0; h < queue.length; h++) {
      const cur = queue[h], cx = cur % GW, cy = (cur / GW) | 0;
      if (cx === gx && cy === gy) break;
      // tenta primeiro seguir na mesma direção: caminhos mais retos
      const first = pd[cur];
      for (let k = 0; k < 4; k++) {
        const di = first >= 0 ? (first + k) % 4 : k;
        const nx = cx + DIRS[di][0], ny = cy + DIRS[di][1];
        if (!pass(cx, cy, nx, ny)) continue;
        const ni = ny * GW + nx;
        if (prev[ni] !== -1) continue;
        prev[ni] = cur; pd[ni] = di; queue.push(ni);
      }
    }
    const gi = gy * GW + gx;
    if (prev[gi] === -1) return null;
    const out = [];
    for (let c = gi; c !== sy * GW + sx; c = prev[c]) out.push([(c % GW) + 0.5, ((c / GW) | 0) + 0.5]);
    return out.reverse();
  }

  /* ---------- icosaedro do núcleo ---------- */
  const ICO = (() => {
    const g = (1 + Math.sqrt(5)) / 2, v = [];
    for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) { v.push([0, s1, s2 * g]); v.push([s1, s2 * g, 0]); v.push([s1 * g, 0, s2]); }
    const n = Math.hypot(1, g);
    const V = v.map(p => p.map(c => c / n)), E = [];
    for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) {
      const d = Math.hypot(V[i][0] - V[j][0], V[i][1] - V[j][1], V[i][2] - V[j][2]);
      if (d < 1.1) E.push([i, j]);
    }
    return { V, E };
  })();

  /* =====================================================================
     escritório
     ===================================================================== */
  O.createOffice = function (canvas) {
    const ctx = canvas.getContext('2d');
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let W = 300, H = 300, dpr = 1, T = 0, last = 0, dead = false;
    const cam = { theta: 0, phi: 0, tTheta: Math.PI / 4, tPhi: 0.94, zoomF: 1.04, tZoomF: 1.04, panX: 0, panY: 0, mode: '3d', ox: GW / 2, oy: GH / 2 };
    if (reduce) { cam.theta = cam.tTheta; cam.phi = cam.tPhi; }
    let introAt = reduce ? 0 : 0.7;
    let c = 1, s = 0, cp = 1, sp = 0, k = 20, cx = 0, cy = 0;
    let selected = null, coreState = 'idle', coreEnv = 0, ambientOn = true, nextAmb = 6;
    const api = { onPick: null, onView: null, onTap: null };
    const X = new Float32Array(4), Y = new Float32Array(4);
    const LX = -0.6, LY = 0.8;

    function resize() {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(120, r.width); H = Math.max(120, r.height);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    const PX = (x, y) => cx + ((x - cam.ox) * c - (y - cam.oy) * s) * k;
    const PY = (x, y, z) => cy + (((x - cam.ox) * s + (y - cam.oy) * c) * cp - z * sp) * k;

    function setupCam() {
      c = Math.cos(cam.theta); s = Math.sin(cam.theta); cp = Math.cos(cam.phi); sp = Math.sin(cam.phi);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const p of [[0, 0], [GW, 0], [GW, GH], [0, GH]]) {
        const xr = (p[0] - cam.ox) * c - (p[1] - cam.oy) * s, yr = ((p[0] - cam.ox) * s + (p[1] - cam.oy) * c) * cp;
        if (xr < x0) x0 = xr; if (xr > x1) x1 = xr; if (yr < y0) y0 = yr; if (yr > y1) y1 = yr;
      }
      const top = 1.7 * sp;
      const fit = Math.min(W / (x1 - x0 + 3.2), H / (y1 - y0 + top + 3.4));
      k = fit * cam.zoomF;
      cx = W / 2 + cam.panX; cy = H / 2 + cam.panY + top * k * 0.42;
    }

    function prism(q, z0, z1, col, face) {
      const zs0 = z0 * sp * k, zs1 = z1 * sp * k;
      for (let i = 0; i < 4; i++) { X[i] = PX(q[i * 2], q[i * 2 + 1]); Y[i] = PY(q[i * 2], q[i * 2 + 1], 0); }
      if (sp > 0.04) {
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) & 3;
          const dx = q[j * 2] - q[i * 2], dy = q[j * 2 + 1] - q[i * 2 + 1];
          const nx = dy, ny = -dx;
          if (nx * s + ny * c <= 1e-4) continue;
          const len = Math.hypot(nx, ny) || 1;
          const f = 0.56 + 0.34 * (0.5 + 0.5 * ((nx * LX + ny * LY) / len));
          ctx.fillStyle = shade(col, f);
          ctx.beginPath();
          ctx.moveTo(X[i], Y[i] - zs0); ctx.lineTo(X[j], Y[j] - zs0); ctx.lineTo(X[j], Y[j] - zs1); ctx.lineTo(X[i], Y[i] - zs1);
          ctx.closePath(); ctx.fill();
          if (face && face.edge === i && zs1 - zs0 > 3) face.paint(ctx, [X[i], Y[i] - zs1, X[j], Y[j] - zs1, X[j], Y[j] - zs0, X[i], Y[i] - zs0], face, T);
        }
      }
      ctx.fillStyle = shade(col, 1);
      ctx.beginPath();
      ctx.moveTo(X[0], Y[0] - zs1); ctx.lineTo(X[1], Y[1] - zs1); ctx.lineTo(X[2], Y[2] - zs1); ctx.lineTo(X[3], Y[3] - zs1);
      ctx.closePath(); ctx.fill();
    }
    function partCmp(A, B) {
      if (A.z1 <= B.z0 + 1e-3) return -1;
      if (B.z1 <= A.z0 + 1e-3) return 1;
      return A.d - B.d;
    }
    function drawParts(parts) {
      if (parts.length > 1) {
        for (const p of parts) { const q = p.q; p.d = ((q[0] + q[2] + q[4] + q[6]) * s + (q[1] + q[3] + q[5] + q[7]) * c) * 0.25; }
        parts.sort(partCmp);
      }
      for (const p of parts) prism(p.q, p.z0, p.z1, p.col, p.face);
    }

    /* ----- agente em peças ----- */
    function agentParts(a) {
      const F = [Math.cos(a.dir), Math.sin(a.dir)], c0 = [a.x, a.y];
      const P = [], sit = a.mode === 'sit', walk = a.mode === 'walk';
      const sw = walk ? Math.sin(a.walk * 5.2) * 0.1 : 0;
      const bob = walk ? Math.abs(Math.sin(a.walk * 5.2)) * 0.025 : Math.sin(a.t * 1.6) * 0.006;
      const calca = a.chefe ? '#3A2A20' : '#2B2B2B';
      const zb = sit ? -0.03 : 0;
      if (sit) {
        P.push(fbox(c0, F, 0.04, 0.3, 0.02, 0.15, 0.27, 0.38, calca));
        P.push(fbox(c0, F, 0.04, 0.3, -0.15, -0.02, 0.27, 0.38, calca));
        P.push(fbox(c0, F, 0.2, 0.3, 0.02, 0.15, 0, 0.27, calca));
        P.push(fbox(c0, F, 0.2, 0.3, -0.15, -0.02, 0, 0.27, calca));
      } else {
        P.push(fbox(c0, F, -0.07 + sw, 0.07 + sw, 0.02, 0.15, 0, 0.3, calca));
        P.push(fbox(c0, F, -0.07 - sw, 0.07 - sw, -0.15, -0.02, 0, 0.3, calca));
      }
      const tz0 = (sit ? 0.27 : 0.3) + bob, tz1 = tz0 + 0.38;
      P.push(fbox(c0, F, -0.1, 0.1, -0.17, 0.17, tz0, tz1, a.cor));
      const typing = sit && a.act === 'work' && a.atSeat;
      if (typing) {
        const d1 = Math.sin(a.t * 15) * 0.014, d2 = Math.sin(a.t * 15 + 2) * 0.014;
        P.push(fbox(c0, F, -0.04, 0.1, 0.17, 0.26, tz0 + 0.16, tz1 - 0.02, a.cor));
        P.push(fbox(c0, F, -0.04, 0.1, -0.26, -0.17, tz0 + 0.16, tz1 - 0.02, a.cor));
        P.push(fbox(c0, F, 0.1, 0.38, 0.15, 0.24, tz0 + 0.16 + d1, tz0 + 0.25 + d1, a.pele));
        P.push(fbox(c0, F, 0.1, 0.38, -0.24, -0.15, tz0 + 0.16 + d2, tz0 + 0.25 + d2, a.pele));
      } else if (a.hold) {
        P.push(fbox(c0, F, -0.05 - sw, 0.05 - sw, 0.17, 0.26, tz0 + 0.04, tz1 - 0.02, a.cor));
        P.push(fbox(c0, F, -0.02, 0.24, -0.26, -0.17, tz0 + 0.14, tz0 + 0.24, a.cor));
        P.push(fbox(c0, F, 0.14, 0.4, -0.3, -0.06, tz0 + 0.24, tz0 + 0.27, a.hold === 'doc' ? '#FFFFFF' : '#6FE3FF'));
      } else {
        P.push(fbox(c0, F, -0.05 - sw, 0.05 - sw, 0.17, 0.26, tz0 + 0.04, tz1 - 0.02, a.cor));
        P.push(fbox(c0, F, -0.05 + sw, 0.05 + sw, -0.26, -0.17, tz0 + 0.04, tz1 - 0.02, a.cor));
      }
      const hz0 = tz1 + 0.02 + zb * 0, hz1 = hz0 + 0.28;
      P.push(fbox(c0, F, -0.14, 0.14, -0.15, 0.15, hz0, hz1, a.pele, { edge: 1, paint: paintEyes }));
      P.push(fbox(c0, F, -0.165, -0.1, -0.165, 0.165, a.longo ? hz0 - 0.06 : hz0 + 0.12, hz1, a.cabelo));
      P.push(fbox(c0, F, -0.165, 0.155, -0.165, 0.165, hz1, hz1 + 0.08, a.cabelo));
      if (sit && a.chair) for (const p of chairParts(a.chair.c, a.chair.f, a.chefe ? '#6FE3FF' : null)) P.push(p);
      return P;
    }

    /* ----- piso, anotações de planta ----- */
    function ground() {
      ctx.setTransform(c * k * dpr, s * cp * k * dpr, -s * k * dpr, c * cp * k * dpr,
        (cx - (cam.ox * c - cam.oy * s) * k) * dpr, (cy - (cam.ox * s + cam.oy * c) * cp * k) * dpr);
    }
    function floorText(txt, x, y, size, align, color, rot) {
      ctx.save();
      ctx.translate(x, y);
      let r = rot || 0;
      const ax = Math.cos(cam.theta + r), ay = Math.sin(cam.theta + r);
      if (ax < -0.02 || (Math.abs(ax) <= 0.02 && ay < 0)) r += Math.PI;
      ctx.rotate(r);
      ctx.scale(size / 20, size / 20);
      ctx.font = '500 20px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(txt, 0, 0);
      ctx.restore();
    }
    function drawFloor() {
      ground();
      // malha externa de planta
      ctx.lineWidth = 0.02;
      for (let i = -14; i <= GW + 14; i++) {
        ctx.strokeStyle = i % 4 === 0 ? 'rgba(111,227,255,.07)' : 'rgba(111,227,255,.03)';
        ctx.beginPath(); ctx.moveTo(i, -14); ctx.lineTo(i, GH + 14); ctx.stroke();
      }
      for (let j = -14; j <= GH + 14; j++) {
        ctx.strokeStyle = j % 4 === 0 ? 'rgba(111,227,255,.07)' : 'rgba(111,227,255,.03)';
        ctx.beginPath(); ctx.moveTo(-14, j); ctx.lineTo(GW + 14, j); ctx.stroke();
      }
      // salas
      for (const r of ROOMS) {
        ctx.fillStyle = r.tint;
        ctx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
        if (r.tint === '#16202B' || r.tint === '#141D27') {
          ctx.strokeStyle = 'rgba(111,227,255,.05)'; ctx.lineWidth = 0.02;
          ctx.beginPath();
          for (let y = r.y0 + 0.25; y < r.y1; y += 0.25) { ctx.moveTo(r.x0, y); ctx.lineTo(r.x1, y); }
          ctx.stroke();
        }
      }
      ctx.strokeStyle = 'rgba(111,227,255,.06)'; ctx.lineWidth = 0.018;
      ctx.beginPath();
      for (let i = 0; i <= GW; i++) { ctx.moveTo(i, 0); ctx.lineTo(i, GH); }
      for (let j = 0; j <= GH; j++) { ctx.moveTo(0, j); ctx.lineTo(GW, j); }
      ctx.stroke();
      // tapetes
      ctx.fillStyle = 'rgba(111,227,255,.05)'; ctx.fillRect(1.3, 7.2, 5.2, 3.4);
      ctx.strokeStyle = 'rgba(111,227,255,.55)'; ctx.lineWidth = 0.035; ctx.strokeRect(1.3, 7.2, 5.2, 3.4);
      ctx.fillStyle = 'rgba(111,227,255,.05)'; ctx.fillRect(15.3, 13.3, 4.4, 3.4);
      ctx.strokeStyle = 'rgba(111,227,255,.25)'; ctx.strokeRect(15.3, 13.3, 4.4, 3.4);
      // emblema do núcleo
      const e = coreEnv;
      ctx.lineWidth = 0.03;
      ctx.strokeStyle = 'rgba(111,227,255,.45)';
      ctx.beginPath(); ctx.arc(CORE.x, CORE.y, 2.25, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(111,227,255,.22)';
      ctx.beginPath(); ctx.arc(CORE.x, CORE.y, 3.1, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(111,227,255,' + (0.35 + e * 0.6).toFixed(2) + ')';
      ctx.lineWidth = 0.045 + e * 0.06;
      ctx.beginPath(); ctx.arc(CORE.x, CORE.y, 1.5 + e * 0.25, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(111,227,255,.45)'; ctx.lineWidth = 0.03;
      ctx.beginPath();
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * TAU + T * 0.05, r0 = 2.25, r1 = i % 3 === 0 ? 2.55 : 2.4;
        ctx.moveTo(CORE.x + Math.cos(a) * r0, CORE.y + Math.sin(a) * r0); ctx.lineTo(CORE.x + Math.cos(a) * r1, CORE.y + Math.sin(a) * r1);
      }
      ctx.stroke();
      // arcos de porta (convenção de planta)
      ctx.strokeStyle = 'rgba(215,235,255,.35)'; ctx.lineWidth = 0.028;
      for (const d of DOORS) {
        if (d[2] === 0 && d[0] === 'H') continue;
        ctx.beginPath();
        if (d[0] === 'V') { ctx.moveTo(d[1], d[2]); ctx.lineTo(d[1] + 0.92, d[2]); ctx.arc(d[1], d[2], 0.92, 0, Math.PI / 2); }
        else { ctx.moveTo(d[1], d[2]); ctx.lineTo(d[1], d[2] + 0.92); ctx.arc(d[1], d[2], 0.92, Math.PI / 2, 0, true); }
        ctx.stroke();
      }
      // nomes das salas pintados no piso
      for (const r of ROOMS) {
        const mx = (r.x0 + r.x1) / 2;
        const ly = r.id === 'nucleo' ? r.y1 - 1.25 : (r.y0 + r.y1) / 2 + (r.id === 'estrategia' ? 2.35 : 0.2);
        floorText(r.n, mx, ly - 0.52, 0.34, 'center', 'rgba(111,227,255,.9)');
        floorText(r.nome, mx, ly, r.nome.length > 14 ? 0.3 : 0.38, 'center', 'rgba(215,235,255,.55)');
      }
      // cotas e carimbo (1 quadro = 1 m)
      ctx.strokeStyle = 'rgba(111,227,255,.8)'; ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(0, GH + 1.2); ctx.lineTo(GW, GH + 1.2); ctx.moveTo(0, GH + 0.95); ctx.lineTo(0, GH + 1.45); ctx.moveTo(GW, GH + 0.95); ctx.lineTo(GW, GH + 1.45);
      ctx.moveTo(GW + 1.2, 0); ctx.lineTo(GW + 1.2, GH); ctx.moveTo(GW + 0.95, 0); ctx.lineTo(GW + 1.45, 0); ctx.moveTo(GW + 0.95, GH); ctx.lineTo(GW + 1.45, GH);
      ctx.stroke();
      floorText('28,0 m', GW / 2, GH + 1.75, 0.42, 'center', 'rgba(111,227,255,.95)');
      floorText('18,0 m', GW + 1.75, GH / 2, 0.42, 'center', 'rgba(111,227,255,.95)', Math.PI / 2);
      floorText('PLANTA VIVA · 1 QUADRO = 1 M · NOV-2026', 0, GH + 2.6, 0.34, 'left', 'rgba(215,235,255,.5)');
      floorText('ENTRADA', 14, -0.75, 0.3, 'center', 'rgba(215,235,255,.5)');
      // norte
      ctx.strokeStyle = 'rgba(215,235,255,.6)'; ctx.fillStyle = 'rgba(215,235,255,.6)'; ctx.lineWidth = 0.04;
      ctx.beginPath(); ctx.moveTo(-1.6, 0.9); ctx.lineTo(-1.6, -0.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-1.6, -0.9); ctx.lineTo(-1.85, -0.35); ctx.lineTo(-1.35, -0.35); ctx.closePath(); ctx.fill();
      floorText('N', -1.6, 1.35, 0.4, 'center', 'rgba(215,235,255,.6)');
      // sombras e seleção
      for (const a of STAFF) {
        ctx.fillStyle = 'rgba(0,0,0,.45)';
        ctx.beginPath(); ctx.arc(a.x, a.y, 0.3, 0, TAU); ctx.fill();
        if (selected === a.id) {
          ctx.strokeStyle = '#6FE3FF'; ctx.lineWidth = 0.06;
          ctx.beginPath(); ctx.arc(a.x, a.y, 0.52 + Math.sin(T * 4) * 0.03, 0, TAU); ctx.stroke();
        }
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    /* ----- núcleo ORION ----- */
    function drawCore() {
      const e = coreEnv, warm = coreState === 'listening';
      const oct = [];
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + Math.PI / 8; oct.push(CORE.x + Math.cos(a) * 0.72, CORE.y + Math.sin(a) * 0.72); }
      // pedestal octogonal: lados visíveis e topo
      const zs = 0.24 * sp * k;
      if (sp > 0.04) for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8, dx = oct[j * 2] - oct[i * 2], dy = oct[j * 2 + 1] - oct[i * 2 + 1];
        const nx = dy, ny = -dx;
        if (nx * s + ny * c <= 0) continue;
        const len = Math.hypot(nx, ny);
        ctx.fillStyle = shade('#1E2B38', 0.56 + 0.34 * (0.5 + 0.5 * ((nx * LX + ny * LY) / len)));
        ctx.beginPath();
        ctx.moveTo(PX(oct[i * 2], oct[i * 2 + 1]), PY(oct[i * 2], oct[i * 2 + 1], 0)); ctx.lineTo(PX(oct[j * 2], oct[j * 2 + 1]), PY(oct[j * 2], oct[j * 2 + 1], 0));
        ctx.lineTo(PX(oct[j * 2], oct[j * 2 + 1]), PY(oct[j * 2], oct[j * 2 + 1], 0) - zs); ctx.lineTo(PX(oct[i * 2], oct[i * 2 + 1]), PY(oct[i * 2], oct[i * 2 + 1], 0) - zs);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) { const px = PX(oct[i * 2], oct[i * 2 + 1]), py = PY(oct[i * 2], oct[i * 2 + 1], 0.24); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6FE3FF';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; const px = PX(CORE.x + Math.cos(a) * 0.36, CORE.y + Math.sin(a) * 0.36), py = PY(CORE.x + Math.cos(a) * 0.36, CORE.y + Math.sin(a) * 0.36, 0.24); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      ctx.closePath(); ctx.fill();
      if (sp < 0.06) return;
      const col = '111,227,255';
      const bx = PX(CORE.x, CORE.y), by0 = PY(CORE.x, CORE.y, 0.24), by1 = PY(CORE.x, CORE.y, 2.5);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createLinearGradient(0, by0, 0, by1);
      g.addColorStop(0, 'rgba(' + col + ',' + (0.26 + e * 0.3).toFixed(2) + ')'); g.addColorStop(1, 'rgba(' + col + ',0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(bx - 0.34 * k, by0); ctx.lineTo(bx + 0.34 * k, by0); ctx.lineTo(bx + 0.9 * k, by1); ctx.lineTo(bx - 0.9 * k, by1); ctx.closePath(); ctx.fill();
      // poliedro
      const zc = 1.3 + Math.sin(T * 1.3) * 0.05, R = 0.52 * (1 + e * 0.22);
      const spin = T * (coreState === 'thinking' ? 1.6 : 0.5), tilt = 0.5 + Math.sin(T * 0.4) * 0.2;
      const cs = Math.cos(spin), sn = Math.sin(spin), ct = Math.cos(tilt), st = Math.sin(tilt);
      const pts = ICO.V.map(v => {
        const y1 = v[1] * ct - v[2] * st, z1 = v[1] * st + v[2] * ct;
        const x2 = v[0] * cs - y1 * sn, y2 = v[0] * sn + y1 * cs;
        return [PX(CORE.x + x2 * R, CORE.y + y2 * R), PY(CORE.x + x2 * R, CORE.y + y2 * R, zc + z1 * R)];
      });
      ctx.beginPath();
      for (const ed of ICO.E) { ctx.moveTo(pts[ed[0]][0], pts[ed[0]][1]); ctx.lineTo(pts[ed[1]][0], pts[ed[1]][1]); }
      ctx.strokeStyle = 'rgba(' + col + ',.28)'; ctx.lineWidth = 4; ctx.stroke();
      ctx.strokeStyle = 'rgba(' + col + ',.95)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.95)';
      for (const p of pts) ctx.fillRect(p[0] - 1.5, p[1] - 1.5, 3, 3);
      // anéis
      for (let ring = 0; ring < 2; ring++) {
        ctx.beginPath();
        const rr = 0.86 + ring * 0.22, ph0 = T * (ring ? -0.7 : 0.9);
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * TAU;
          const px = CORE.x + Math.cos(a) * rr, py = CORE.y + Math.sin(a) * rr, pz = zc + Math.sin(a + ph0) * 0.26 * (ring ? 1 : -1);
          if (i) ctx.lineTo(PX(px, py), PY(px, py, pz)); else ctx.moveTo(PX(px, py), PY(px, py, pz));
        }
        ctx.strokeStyle = ring ? 'rgba(220,240,255,' + (0.3 + e * 0.4).toFixed(2) + ')' : 'rgba(' + col + ',.55)';
        ctx.lineWidth = 1.1; ctx.stroke();
      }
      ctx.restore();
    }

    /* ----- etiquetas e balões ----- */
    function roundRect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
    }
    function drawTags(now) {
      const list = STAFF.slice().sort((a, b) => a.sy - b.sy);
      ctx.textBaseline = 'middle';
      for (const a of list) {
        const hx = PX(a.x, a.y), hy = PY(a.x, a.y, a.mode === 'sit' ? 1.02 : 1.1) - 9;
        a.sx = hx; a.sy = PY(a.x, a.y, 0.5);
        ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
        const nm = a.nome.toUpperCase();
        const tw = ctx.measureText(nm).width, w = tw + 20, h = 15;
        const sel = selected === a.id;
        ctx.fillStyle = sel ? '#6FE3FF' : 'rgba(4,12,20,.9)';
        roundRect(hx - w / 2, hy - h, w, h, 3); ctx.fill();
        ctx.strokeStyle = sel ? '#6FE3FF' : 'rgba(111,227,255,.3)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = a.cor; ctx.fillRect(hx - w / 2 + 5, hy - h / 2 - 2.5, 5, 5);
        ctx.fillStyle = sel ? '#03070C' : '#E6F4FF'; ctx.textAlign = 'left';
        ctx.fillText(nm, hx - w / 2 + 14, hy - h / 2 + 0.5);
        const b = a.bubble;
        if (b && now < b.until) {
          ctx.font = '600 11px Manrope, system-ui, sans-serif';
          const bw = Math.min(190, ctx.measureText(b.text).width) + 16, bh = a.progress != null ? 25 : 20;
          const bx = hx - bw / 2, by = hy - h - 6 - bh;
          let bg = 'rgba(4,12,20,.94)', fg = '#E6F4FF', bd = 'rgba(111,227,255,.35)';
          if (b.kind === 'work') { bg = 'rgba(4,12,20,.94)'; fg = '#6FE3FF'; bd = 'rgba(111,227,255,.6)'; }
          else if (b.kind === 'done') { bg = '#4BE3A8'; fg = '#03070C'; bd = null; }
          else if (b.kind === 'wait') { bg = 'rgba(4,12,20,.94)'; fg = '#FFB547'; bd = '#FFB547'; }
          else if (b.kind === 'err') { bg = '#E5484D'; fg = '#FFFFFF'; bd = null; }
          ctx.fillStyle = bg; roundRect(bx, by, bw, bh, 4); ctx.fill();
          if (bd) { ctx.strokeStyle = bd; ctx.lineWidth = 1; ctx.stroke(); }
          ctx.beginPath(); ctx.moveTo(hx - 4, by + bh - 0.5); ctx.lineTo(hx + 4, by + bh - 0.5); ctx.lineTo(hx, by + bh + 4.5); ctx.closePath(); ctx.fillStyle = bg; ctx.fill();
          ctx.fillStyle = fg; ctx.textAlign = 'center';
          ctx.fillText(b.text, hx, by + 10.5, 176);
          if (a.progress != null) {
            ctx.fillStyle = 'rgba(244,248,255,.18)'; ctx.fillRect(bx + 8, by + bh - 6, bw - 16, 2.5);
            const pr = a.progress < 0 ? (0.25 + 0.75 * Math.abs(Math.sin(T * 1.4))) : Math.min(1, a.progress);
            ctx.fillStyle = '#6FE3FF';
            if (a.progress < 0) { const seg = (bw - 16) * 0.3, off = ((T * 0.7) % 1) * (bw - 16 + seg) - seg; ctx.fillRect(Math.max(bx + 8, bx + 8 + off), by + bh - 6, Math.max(0, Math.min(seg, bx + bw - 8 - (bx + 8 + off), bx + 8 + off + seg - (bx + 8))), 2.5); }
            else ctx.fillRect(bx + 8, by + bh - 6, (bw - 16) * pr, 2.5);
          }
        } else if (b) a.bubble = null;
      }
    }

    /* ----- lógica dos agentes ----- */
    function lerpA(a, b, t) { let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * t; }
    function arrive(a) {
      a.path = null;
      a.mode = a.arrSit ? 'sit' : 'stand';
      a.dirT = a.arrDir;
      a.atSeat = !!a.arrSeat;
      if (a.arrSit) a.chair = a.arrChair;
      const cb = a.onArrive; a.onArrive = null;
      if (cb) cb(a);
    }
    function sendTo(a, x, y, f, sit, isSeat, cb) {
      const path = findPath(Math.floor(a.x), Math.floor(a.y), x, y);
      a.arrSit = !!sit; a.arrDir = Math.atan2(f[1], f[0]); a.arrSeat = !!isSeat;
      a.arrChair = sit ? { c: [x + 0.5, y + 0.5], f, key: x + ':' + y } : null;
      a.onArrive = cb || null; a.atSeat = false;
      if (path === null) { a.x = x + 0.5; a.y = y + 0.5; a.dir = a.arrDir; arrive(a); return; }
      if (!path.length) { arrive(a); return; }
      a.path = path; a.mode = 'walk';
    }
    function release(a) {
      for (const g in claimed) for (const i in claimed[g]) if (claimed[g][i] === a.id) delete claimed[g][i];
    }
    function goSeat(id, cb) {
      const a = staffById[id]; if (!a) return;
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
      const sp0 = list[pick];
      sendTo(a, sp0.x, sp0.y, sp0.f, !!sp0.sit, false, cb);
      return true;
    }
    function step(dt) {
      for (const a of STAFF) {
        a.t += dt;
        if (a.path && a.path.length) {
          const tg = a.path[0], dx = tg[0] - a.x, dy = tg[1] - a.y, d = Math.hypot(dx, dy), sl = a.speed * dt;
          if (d <= sl) { a.x = tg[0]; a.y = tg[1]; a.walk += d; a.path.shift(); if (!a.path.length) arrive(a); }
          else { a.x += (dx / d) * sl; a.y += (dy / d) * sl; a.walk += sl; a.dir = lerpA(a.dir, Math.atan2(dy, dx), 1 - Math.pow(0.0004, dt)); }
        } else if (a.dirT != null) {
          a.dir = lerpA(a.dir, a.dirT, 1 - Math.pow(0.002, dt));
        }
      }
      // vida ambiente: quem está livre às vezes levanta para um café ou uma olhada no painel
      if (ambientOn && !reduce) {
        nextAmb -= dt;
        if (nextAmb <= 0) {
          nextAmb = 7 + Math.random() * 9;
          const idle = STAFF.filter(a => !a.chefe && a.act === 'idle' && a.atSeat && a.mode === 'sit' && !a.amb);
          const out = STAFF.filter(a => a.amb).length;
          if (idle.length && out < 2) {
            const a = idle[(Math.random() * idle.length) | 0];
            a.amb = true;
            const ok = goSpot(a.id, 'pausa', () => {
              setTimeout(() => { if (a.amb && a.act === 'idle') goSeat(a.id); }, 4500 + Math.random() * 5000);
            });
            if (!ok) a.amb = null;
          }
        }
      }
    }

    /* ----- quadro ----- */
    function frame(now) {
      if (dead) return;
      requestAnimationFrame(frame);
      if (document.hidden) { last = now; return; }
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; T += dt;
      if (introAt > 0) { introAt -= dt; }
      else {
        const e = 1 - Math.pow(0.012, dt);
        cam.theta += (cam.tTheta - cam.theta) * e; cam.phi += (cam.tPhi - cam.phi) * e;
      }
      cam.zoomF += (cam.tZoomF - cam.zoomF) * (1 - Math.pow(0.004, dt));
      coreEnv += ((O.coreLevel || 0) - coreEnv) * (1 - Math.pow(0.001, dt));
      step(dt);
      setupCam();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      // laje
      prism([0, 0, GW, 0, GW, GH, 0, GH], -0.34, 0, '#0B121A');
      drawFloor();
      // objetos por profundidade
      const occ = {};
      for (const a of STAFF) if (a.mode === 'sit' && a.chair) occ[a.chair.key] = 1;
      const list = [];
      for (const o of objs) { if (o.chairKey && occ[o.chairKey]) continue; o.key = o.cx * s + o.cy * c; list.push(o); }
      for (const a of STAFF) list.push({ key: a.x * s + a.y * c + 0.001, agent: a });
      list.push({ key: CORE.x * s + CORE.y * c, core: 1 });
      list.sort((p, q) => p.key - q.key);
      for (const o of list) {
        if (o.agent) drawParts(agentParts(o.agent));
        else if (o.core) drawCore();
        else if (o.parts.length === 1) { const p = o.parts[0]; prism(p.q, p.z0, p.z1, p.col, p.face); }
        else drawParts(o.parts);
      }
      drawTags(performance.now());
    }

    /* ----- entrada ----- */
    let drag = null;
    function pick(mx, my) {
      let best = null, bd = 30;
      for (const a of STAFF) { const d = Math.hypot(a.sx - mx, a.sy - 14 - my); if (d < bd) { bd = d; best = a; } }
      return best;
    }
    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, mx: 0, pan: e.shiftKey || e.button === 2 || e.button === 1 };
    });
    canvas.addEventListener('pointermove', e => {
      const r = canvas.getBoundingClientRect();
      if (!drag) { canvas.style.cursor = 'pointer'; return; }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY; drag.mx += Math.abs(dx) + Math.abs(dy);
      if (drag.mx < 4) return;
      canvas.style.cursor = 'grabbing';
      if (drag.pan) { cam.panX += dx; cam.panY += dy; }
      else {
        cam.tTheta -= dx * 0.006; cam.theta = cam.tTheta;
        if (cam.mode === '3d') { cam.tPhi = Math.max(0.42, Math.min(1.2, cam.tPhi + dy * 0.004)); cam.phi = cam.tPhi; }
      }
    });
    canvas.addEventListener('pointerup', e => {
      const r = canvas.getBoundingClientRect();
      if (drag && drag.mx < 5) {
        const a = pick(e.clientX - r.left, e.clientY - r.top);
        selected = a ? a.id : null;
        if (api.onPick) api.onPick(selected);
        if (api.onTap) api.onTap(a ? a.id : null);
      }
      drag = null; canvas.style.cursor = 'grab';
    });
    canvas.addEventListener('pointercancel', () => { drag = null; });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('wheel', e => { e.preventDefault(); cam.tZoomF = Math.max(0.6, Math.min(3.2, cam.tZoomF * Math.exp(-e.deltaY * 0.0012))); }, { passive: false });
    canvas.addEventListener('dblclick', () => api.reset());

    resize();
    if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas); else window.addEventListener('resize', resize);
    requestAnimationFrame(frame);

    Object.assign(api, {
      staff: STAFF, rooms: ROOMS,
      get: id => staffById[id],
      goSeat, goSpot,
      release: id => { const a = staffById[id]; if (a) release(a); },
      setAct(id, act) { const a = staffById[id]; if (a) { a.act = act; if (act !== 'idle') a.amb = null; } },
      say(id, text, kind, ms) { const a = staffById[id]; if (a) a.bubble = { text: String(text).slice(0, 34), kind: kind || 'talk', until: performance.now() + (ms || 4000) }; },
      hush(id) { const a = staffById[id]; if (a) { a.bubble = null; a.progress = null; } },
      setProgress(id, p) { const a = staffById[id]; if (a) a.progress = p; },
      hold(id, what) { const a = staffById[id]; if (a) a.hold = what || null; },
      view(mode) {
        cam.mode = mode; introAt = 0;
        if (mode === 'planta') { cam.tPhi = 0; cam.tTheta = Math.round((cam.tTheta - 0.01) / (Math.PI / 2)) * (Math.PI / 2); }
        else { cam.tPhi = 0.94; cam.tTheta = Math.round((cam.tTheta - Math.PI / 4) / (Math.PI / 2)) * (Math.PI / 2) + Math.PI / 4; }
        if (api.onView) api.onView(mode);
      },
      mode: () => cam.mode,
      rotate(dir) { cam.tTheta += dir * Math.PI / 2; introAt = 0; },
      zoomBy(f) { cam.tZoomF = Math.max(0.6, Math.min(3.2, cam.tZoomF * f)); },
      reset() { cam.panX = 0; cam.panY = 0; cam.tZoomF = 1.04; api.view(cam.mode); },
      select(id) { selected = id; },
      setCore(st) { coreState = st; },
      ambient(on) { ambientOn = on; },
      destroy() { dead = true; },
    });
    return api;
  };
})();
