/* ORION — orbe de partículas (canvas 2D, código próprio).
   Estados: idle | listening | thinking | speaking. pulse(v) injeta energia de voz. */
(function () {
  'use strict';
  const O = (window.O = window.O || {});

  O.createOrb = function (canvas) {
    const ctx = canvas.getContext('2d');
    const N = 820;
    const base = new Float32Array(N * 3);
    const shell = new Float32Array(N);
    const ph = new Float32Array(N);
    const sx = new Float32Array(N), sy = new Float32Array(N), sd = new Float32Array(N);
    const GA = Math.PI * (3 - Math.sqrt(5));
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

    for (let i = 0; i < N; i++) {
      const y = 1 - (2 * (i + 0.5)) / N;
      const r = Math.sqrt(1 - y * y);
      const a = i * GA + (rnd() - 0.5) * 0.5;
      base[i * 3] = Math.cos(a) * r;
      base[i * 3 + 1] = y + (rnd() - 0.5) * 0.06;
      base[i * 3 + 2] = Math.sin(a) * r;
      shell[i] = 0.8 + 0.2 * Math.pow(rnd(), 0.55);
      ph[i] = rnd() * 1000;
    }
    // ligações fixas: os vizinhos mais próximos de cada partícula
    const pairs = [];
    const seen = new Set();
    for (let i = 0; i < N; i++) {
      const best = [];
      for (let j = 0; j < N; j++) {
        if (i === j) continue;
        const dx = base[i * 3] - base[j * 3], dy = base[i * 3 + 1] - base[j * 3 + 1], dz = base[i * 3 + 2] - base[j * 3 + 2];
        const d = dx * dx + dy * dy + dz * dz;
        if (d < 0.05) best.push([d, j]);
      }
      best.sort((p, q) => p[0] - q[0]);
      for (let k = 0; k < Math.min(3, best.length); k++) {
        const j = best[k][1];
        const key = i < j ? i * N + j : j * N + i;
        if (!seen.has(key)) { seen.add(key); pairs.push(i, j); }
      }
    }
    const L = pairs.length / 2;
    const electrons = [];

    const T = {
      idle:      { rad: 0.94, spd: 0.16, bri: 0.78, lin: 0.48, wob: 0.035, el: 0 },
      listening: { rad: 0.84, spd: 0.24, bri: 0.85, lin: 0.55, wob: 0.05,  el: 0 },
      thinking:  { rad: 0.70, spd: 0.70, bri: 0.80, lin: 1.00, wob: 0.03,  el: 26 },
      speaking:  { rad: 0.80, spd: 0.22, bri: 0.95, lin: 0.85, wob: 0.045, el: 0 },
    };
    let state = 'idle';
    const cur = Object.assign({}, T.idle);
    let energy = 0, env = 0, rotY = 0, rotX = 0.25, tumble = 0, warm = 0, t = 0, last = 0;
    let W = 0, H = 0, dpr = 1, raf = 0, dead = false;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function resize() {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(60, r.width); H = Math.max(60, r.height);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }

    function frame(now) {
      if (dead) return;
      raf = requestAnimationFrame(frame);
      if (document.hidden) { last = now; return; }
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
      t += dt;
      const g = T[state];
      const k = 1 - Math.pow(0.02, dt);
      for (const key in g) cur[key] += (g[key] - cur[key]) * k;
      warm += ((state === 'listening' ? 1 : 0) - warm) * k * 1.6;
      energy *= Math.pow(0.03, dt);
      // envelope de fala sintético quando o estado é "falando"
      let speech = 0;
      if (state === 'speaking') {
        speech = Math.max(0, Math.sin(t * 9.1) * 0.5 + Math.sin(t * 5.3 + 1.7) * 0.35 + Math.sin(t * 13.7) * 0.2) * (0.6 + 0.4 * Math.sin(t * 1.3));
      }
      env += ((Math.min(1, energy + speech)) - env) * (1 - Math.pow(0.0005, dt));
      tumble *= Math.pow(0.12, dt);
      rotY += dt * (cur.spd + tumble * 3) * (reduce ? 0.3 : 1);
      rotX = 0.25 + Math.sin(t * 0.21) * 0.12 + tumble * Math.sin(t * 2.1) * 0.5;

      const cx = W / 2, cy = H / 2;
      const R = Math.min(W, H) * 0.4 * (cur.rad + env * 0.16);
      const cY = Math.cos(rotY), sY = Math.sin(rotY), cX = Math.cos(rotX), sX = Math.sin(rotX);
      const f = 3.2;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      // halo
      const halo = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.55);
      const hr = Math.round(200 + warm * 55), hg = Math.round(200 - warm * 70), hb = Math.round(205 - warm * 165);
      halo.addColorStop(0, `rgba(${hr},${hg},${hb},${0.10 + env * 0.16})`);
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo; ctx.fillRect(0, 0, W, H);

      for (let i = 0; i < N; i++) {
        const p = ph[i];
        const wob = 1 + Math.sin(t * 1.1 + p) * cur.wob + env * 0.2 * Math.sin(t * 7 + p * 3.1) * 0.5 + env * 0.07;
        const rr = shell[i] * wob;
        let x = base[i * 3] * rr, y = base[i * 3 + 1] * rr, z = base[i * 3 + 2] * rr;
        const x1 = x * cY + z * sY, z1 = -x * sY + z * cY;
        const y2 = y * cX - z1 * sX, z2 = y * sX + z1 * cX;
        const s = f / (f - z2);
        sx[i] = cx + x1 * R * s; sy[i] = cy + y2 * R * s; sd[i] = z2;
      }

      ctx.globalCompositeOperation = 'lighter';
      const cr = Math.round(205 + warm * 50), cg = Math.round(208 - warm * 86), cb = Math.round(214 - warm * 180);
      // linhas em 3 faixas de profundidade
      ctx.lineWidth = 0.7;
      for (let band = 0; band < 3; band++) {
        const lo = -1.2 + band * 0.8, hi = lo + 0.8;
        ctx.beginPath();
        for (let l = 0; l < L; l++) {
          const a = pairs[l * 2], b = pairs[l * 2 + 1];
          const d = (sd[a] + sd[b]) * 0.5;
          if (d < lo || d >= hi) continue;
          ctx.moveTo(sx[a], sy[a]); ctx.lineTo(sx[b], sy[b]);
        }
        const al = (0.05 + band * 0.085) * cur.lin * (0.75 + env * 0.9);
        ctx.strokeStyle = `rgba(${cr},${cg},${cb},${al.toFixed(3)})`;
        ctx.stroke();
      }
      // partículas
      for (let band = 0; band < 3; band++) {
        const lo = -1.2 + band * 0.8, hi = lo + 0.8;
        const al = (0.22 + band * 0.26) * cur.bri * (0.8 + env * 0.5);
        ctx.fillStyle = `rgba(${Math.min(255, cr + 60)},${Math.min(255, cg + 40)},${cb},${Math.min(1, al).toFixed(3)})`;
        const sz = 1 + band * 0.45 + env * 0.7;
        for (let i = 0; i < N; i++) {
          const d = sd[i];
          if (d < lo || d >= hi) continue;
          ctx.fillRect(sx[i] - sz / 2, sy[i] - sz / 2, sz, sz);
        }
      }
      // elétrons: pontos que correm pelas ligações enquanto pensa
      const want = Math.round(cur.el);
      while (electrons.length < want) electrons.push({ l: (Math.random() * L) | 0, u: Math.random(), v: 0.6 + Math.random() * 1.6 });
      if (electrons.length > want) electrons.length = want;
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      for (const e of electrons) {
        e.u += dt * e.v;
        if (e.u >= 1) { e.u = 0; e.l = (Math.random() * L) | 0; }
        const a = pairs[e.l * 2], b = pairs[e.l * 2 + 1];
        const x = sx[a] + (sx[b] - sx[a]) * e.u, y = sy[a] + (sy[b] - sy[a]) * e.u;
        ctx.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
      }
      ctx.globalCompositeOperation = 'source-over';
      if (O.onOrbFrame) O.onOrbFrame(env, state);
    }

    resize();
    if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
    else window.addEventListener('resize', resize);
    raf = requestAnimationFrame(frame);

    return {
      setState(s) { if (T[s] && s !== state) { state = s; tumble = 1; } },
      getState() { return state; },
      pulse(v) { energy = Math.min(1.2, energy + (v == null ? 0.5 : v)); },
      destroy() { dead = true; cancelAnimationFrame(raf); },
    };
  };
})();
