/* ORION · Olho de Deus — motor do globo 3D (three r128)
   Globo com mar e terra em azul, contornos ciano brilhantes, atmosfera, estrelas,
   dia e noite pela posição real do Sol, camadas de pontos (com pulso), anéis de
   terremoto, sobreposições em textura (calor, nuvens, chuva, imagem de satélite),
   partículas de vento, marcador de foco e escolha por clique. */
(function () {
  'use strict';
  const O = window.O = window.O || {};
  const R = 100;
  const D2R = Math.PI / 180;

  function ll2v(lat, lon, r) {
    const phi = (90 - lat) * D2R, th = (lon + 180) * D2R;
    return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
  }
  function sunLatLon(d) {
    const start = Date.UTC(d.getUTCFullYear(), 0, 0);
    const N = (d - start) / 864e5;
    const decl = -23.44 * Math.cos(2 * Math.PI / 365 * (N + 10));
    const h = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
    return { lat: decl, lon: -15 * (h - 12) };
  }
  function texFromCanvas(cv) {
    const ctx = cv.getContext('2d');
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    const w = cv.width, h = cv.height, src = img.data, dst = new Uint8Array(src.length);
    for (let y = 0; y < h; y++) dst.set(src.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    const t = new THREE.DataTexture(dst, w, h, THREE.RGBAFormat);
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4; t.needsUpdate = true;
    return t;
  }

  O.createGlobe = function (canvas, opts) {
    opts = opts || {};
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' }); }
    catch (e) { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'default', failIfMajorPerformanceCaveat: false }); }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setClearColor(0x000000, 1);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 1, 6000);
    const world = new THREE.Group(); scene.add(world);

    /* estrelas */
    {
      const n = 2600, pos = new Float32Array(n * 3), sz = new Float32Array(n);
      for (let i = 0; i < n; i++) { const v = new THREE.Vector3().randomDirection ? new THREE.Vector3().randomDirection() : new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(); v.multiplyScalar(1800 + Math.random() * 1600); pos.set([v.x, v.y, v.z], i * 3); sz[i] = Math.random() < 0.06 ? 2.6 : 0.6 + Math.random() * 1.2; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('size', new THREE.BufferAttribute(sz, 1));
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { pr: { value: renderer.getPixelRatio() } },
        vertexShader: 'attribute float size; uniform float pr; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * pr; gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard; gl_FragColor = vec4(vec3(0.85,0.9,1.0), smoothstep(0.5,0.0,d)*0.8); }' });
      scene.add(new THREE.Points(g, m));
    }

    /* textura base "neon" desenhada a partir dos países */
    const sunU = { value: new THREE.Vector3(1, 0, 0) };
    const globeU = { map: { value: null }, night: { value: null }, hasNight: { value: 0 }, sun: sunU, mode: { value: 0 } };
    const globeMat = new THREE.ShaderMaterial({
      uniforms: globeU,
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vW; void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: [
        'uniform sampler2D map; uniform sampler2D night; uniform float hasNight; uniform vec3 sun; uniform float mode;',
        'varying vec2 vUv; varying vec3 vN; varying vec3 vW;',
        'void main(){',
        ' vec3 base = texture2D(map, vUv).rgb;',
        ' float l = dot(normalize(vN), normalize(sun));',
        ' float day = smoothstep(-0.18, 0.22, l);',
        ' vec3 col;',
        ' if (mode < 0.5) { col = base * mix(0.52, 1.08, day); }',
        ' else { vec3 nt = hasNight > 0.5 ? texture2D(night, vUv).rgb * 1.35 : base * 0.12; col = mix(nt, base * (0.35 + 0.85 * max(l, 0.0)), day); }',
        ' vec3 vd = normalize(cameraPosition - vW);',
        ' float rim = pow(1.0 - max(dot(normalize(vN), vd), 0.0), 2.6);',
        ' col += vec3(0.25, 0.75, 1.0) * rim * 0.55;',
        ' gl_FragColor = vec4(col, 1.0);',
        '}'].join('\n'),
    });
    const globe = new THREE.Mesh(new THREE.SphereGeometry(R, 160, 110), globeMat);
    world.add(globe);

    /* atmosfera */
    const atm = new THREE.Mesh(new THREE.SphereGeometry(R * 1.16, 96, 64), new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying vec3 vN; void main(){ float i = pow(0.72 - dot(vN, vec3(0.0,0.0,1.0)), 3.2); gl_FragColor = vec4(0.22, 0.62, 1.0, 1.0) * i * 1.25; }',
    }));
    scene.add(atm);

    /* contornos em 3D (costas e fronteiras) */
    const lines = new THREE.Group(); world.add(lines);
    function addLines(multi, color, opacity, rr) {
      const pts = [];
      for (const line of multi) for (let i = 1; i < line.length; i++) {
        const a = line[i - 1], b = line[i];
        if (Math.abs(a[0] - b[0]) > 180) continue;
        const va = ll2v(a[1], a[0], rr), vb = ll2v(b[1], b[0], rr);
        pts.push(va.x, va.y, va.z, vb.x, vb.y, vb.z);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
      const ls = new THREE.LineSegments(g, m); lines.add(ls); return ls;
    }

    function paintNeon(geo) {
      const W = 4096, H = 2048;
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const c = cv.getContext('2d');
      const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#071b4d'); g.addColorStop(0.5, '#0b2f7c'); g.addColorStop(1, '#071b4d');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      // textura fina de mar
      c.globalAlpha = 0.05; for (let i = 0; i < 9000; i++) { c.fillStyle = Math.random() < 0.5 ? '#1b4fb0' : '#04133a'; c.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 6, 1 + Math.random() * 2); } c.globalAlpha = 1;
      const X = lon => (lon + 180) / 360 * W, Y = lat => (90 - lat) / 180 * H;
      const ring = r => { r.forEach((p, i) => { const x = X(p[0]), y = Y(p[1]); if (i === 0) c.moveTo(x, y); else if (Math.abs(p[0] - r[i - 1][0]) > 180) c.moveTo(x, y); else c.lineTo(x, y); }); c.closePath(); };
      if (geo && geo.land) {
        c.beginPath();
        for (const f of geo.land) { const cs = f.type === 'Polygon' ? [f.coordinates] : f.coordinates; for (const poly of cs) for (const r of poly) ring(r); }
        const lg = c.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, '#2a62c9'); lg.addColorStop(0.5, '#1d55c0'); lg.addColorStop(1, '#2a62c9');
        c.fillStyle = lg; c.fill('evenodd');
        c.save(); c.clip('evenodd');
        c.globalAlpha = 0.09; for (let i = 0; i < 16000; i++) { c.fillStyle = Math.random() < 0.5 ? '#6aa2ff' : '#0b2a6e'; c.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 5, 2 + Math.random() * 4); }
        c.restore(); c.globalAlpha = 1;
      }
      // grade
      c.strokeStyle = 'rgba(120,180,255,0.10)'; c.lineWidth = 1.2;
      for (let lon = -180; lon <= 180; lon += 15) { c.beginPath(); c.moveTo(X(lon), 0); c.lineTo(X(lon), H); c.stroke(); }
      for (let lat = -75; lat <= 75; lat += 15) { c.beginPath(); c.moveTo(0, Y(lat)); c.lineTo(W, Y(lat)); c.stroke(); }
      if (geo && geo.borders) {
        c.strokeStyle = 'rgba(120,240,255,0.55)'; c.lineWidth = 1.6; c.beginPath();
        for (const line of geo.borders) line.forEach((p, i) => { if (i === 0 || Math.abs(p[0] - line[i - 1][0]) > 180) c.moveTo(X(p[0]), Y(p[1])); else c.lineTo(X(p[0]), Y(p[1])); });
        c.stroke();
      }
      if (geo && geo.coast) {
        c.shadowColor = 'rgba(90,240,255,0.9)'; c.shadowBlur = 10; c.strokeStyle = 'rgba(160,250,255,0.95)'; c.lineWidth = 3; c.beginPath();
        for (const line of geo.coast) line.forEach((p, i) => { if (i === 0 || Math.abs(p[0] - line[i - 1][0]) > 180) c.moveTo(X(p[0]), Y(p[1])); else c.lineTo(X(p[0]), Y(p[1])); });
        c.stroke(); c.shadowBlur = 0;
      }
      return cv;
    }
    let neonTex = texFromCanvas(paintNeon(null));
    globeU.map.value = neonTex;
    let geoData = null;
    function setGeo(geo) {
      geoData = geo;
      if (neonTex) neonTex.dispose();
      neonTex = texFromCanvas(paintNeon(geo));
      if (style === 'neon') globeU.map.value = neonTex;
      while (lines.children.length) { const l = lines.children.pop(); l.geometry.dispose(); }
      if (geo.coast) addLines(geo.coast, 0x8ff6ff, 0.85, R * 1.0015);
      if (geo.borders) addLines(geo.borders, 0x5fd8ff, 0.35, R * 1.0012);
      lines.visible = style === 'neon';
    }

    /* estilos de mapa */
    let style = 'neon';
    const imgCache = {};
    function loadTex(url) {
      if (imgCache[url]) return imgCache[url];
      imgCache[url] = new Promise((res, rej) => {
        const im = new Image(); im.crossOrigin = 'anonymous';
        im.onload = () => { const t = new THREE.Texture(im); t.needsUpdate = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; res(t); };
        im.onerror = () => { delete imgCache[url]; rej(new Error('imagem')); };
        im.src = url;
      });
      return imgCache[url];
    }
    async function setStyle(s, src) {
      style = s;
      if (s === 'neon') { globeU.map.value = neonTex; globeU.mode.value = 0; globeU.hasNight.value = 0; lines.visible = true; return true; }
      const day = await loadTex(src.day);
      if (style !== s) return false;
      globeU.map.value = day; globeU.mode.value = 1; lines.visible = !!src.lines;
      if (src.night) { try { globeU.night.value = await loadTex(src.night); globeU.hasNight.value = 1; } catch (e) { globeU.hasNight.value = 0; } } else globeU.hasNight.value = 0;
      return true;
    }

    /* sobreposições (calor, nuvens, chuva, imagem) */
    const overlays = {};
    function overlay(id, cvOrUrl, opacity) {
      if (overlays[id]) { world.remove(overlays[id]); overlays[id].material.map && overlays[id].material.map.dispose(); overlays[id].geometry.dispose(); delete overlays[id]; }
      if (!cvOrUrl) return Promise.resolve();
      const make = tex => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(R * (1.003 + Object.keys(overlays).length * 0.0015), 128, 90), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: opacity == null ? 0.6 : opacity, depthWrite: false }));
        overlays[id] = m; world.add(m);
      };
      if (typeof cvOrUrl === 'string') return loadTex(cvOrUrl).then(make);
      make(texFromCanvas(cvOrUrl)); return Promise.resolve();
    }

    /* camadas de pontos */
    const ptVS = [
      'attribute vec3 color; attribute float size; attribute float phase; uniform float time; uniform float pr; uniform float k;',
      'varying vec3 vC; varying float vP; varying float vF;',
      'void main(){ vC = color; vP = phase; vec4 mv = modelViewMatrix * vec4(position,1.0);',
      ' vec3 nw = normalize((modelMatrix * vec4(position,1.0)).xyz); vec3 cw = normalize(cameraPosition);',
      ' vF = dot(nw, cw);',
      ' gl_PointSize = size * pr * k / -mv.z; gl_Position = projectionMatrix * mv; }'].join('\n');
    const ptFS = {
      dot: 'uniform float time; varying vec3 vC; varying float vP; varying float vF; void main(){ if (vF < 0.02) discard; float d = length(gl_PointCoord-0.5); if (d>0.5) discard; float core = smoothstep(0.26,0.05,d); float glow = smoothstep(0.5,0.0,d)*0.45; float pulse = 0.85 + 0.15*sin(time*3.0+vP*6.28); gl_FragColor = vec4(mix(vC, vec3(1.0), core*0.18), min(1.0, core + glow) * pulse); }',
      ring: 'uniform float time; varying vec3 vC; varying float vP; varying float vF; void main(){ if (vF < 0.02) discard; float d = length(gl_PointCoord-0.5)*2.0; if (d>1.0) discard; float t = fract(time*0.45 + vP); float r = abs(d - t); float ring = smoothstep(0.13,0.0,r) * (1.0 - t*0.85); float halo = smoothstep(0.42,0.3,abs(d-0.36))*0.0; float core = smoothstep(0.2,0.08,d); float edge = smoothstep(0.06,0.0,abs(d-0.2))*0.9; gl_FragColor = vec4(mix(vC, vec3(1.0), core*0.35), max(max(ring, edge), core)); }',
      sat: 'uniform float time; varying vec3 vC; varying float vP; varying float vF; void main(){ if (vF < -0.25) discard; float d = length(gl_PointCoord-0.5); if (d>0.5) discard; float a = smoothstep(0.5,0.05,d); gl_FragColor = vec4(vC, a * (vF < 0.0 ? 0.25 : 0.95)); }',
    };
    const timeU = { value: 0 };
    const layers = {};
    function setLayer(id, items, o) {
      o = o || {};
      removeLayer(id);
      if (!items || !items.length) return;
      const n = items.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), sz = new Float32Array(n), ph = new Float32Array(n);
      const c = new THREE.Color();
      items.forEach((it, i) => {
        const v = ll2v(it.lat, it.lon, R * (1 + (it.alt || o.alt || 0.004)));
        pos.set([v.x, v.y, v.z], i * 3);
        c.set(it.color || o.color || '#ffffff'); col.set([c.r, c.g, c.b], i * 3);
        sz[i] = it.size || o.size || 3; ph[i] = it.phase != null ? it.phase : Math.random();
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('size', new THREE.BufferAttribute(sz, 1)); g.setAttribute('phase', new THREE.BufferAttribute(ph, 1));
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: o.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending, uniforms: { time: timeU, pr: { value: renderer.getPixelRatio() }, k: { value: 300 } }, vertexShader: ptVS, fragmentShader: ptFS[o.kind || 'dot'] });
      const p = new THREE.Points(g, m); p.renderOrder = 5 + (o.order || 0); p.frustumCulled = false;
      world.add(p);
      layers[id] = { pts: p, items, o, visible: true };
    }
    function moveLayer(id, positions) { // atualiza posições (satélites, vento)
      const L = layers[id]; if (!L) return;
      const a = L.pts.geometry.attributes.position;
      for (let i = 0; i < positions.length && i < L.items.length; i++) { const p = positions[i]; if (!p) continue; const v = ll2v(p.lat, p.lon, R * (1 + p.alt)); a.array[i * 3] = v.x; a.array[i * 3 + 1] = v.y; a.array[i * 3 + 2] = v.z; L.items[i].lat = p.lat; L.items[i].lon = p.lon; L.items[i].alt = p.alt; }
      a.needsUpdate = true;
    }
    function removeLayer(id) { const L = layers[id]; if (!L) return; world.remove(L.pts); L.pts.geometry.dispose(); L.pts.material.dispose(); delete layers[id]; }

    /* vento: partículas que seguem o campo */
    let wind = null;
    function setWind(field) {
      removeLayer('_vento'); wind = null;
      if (!field) return;
      const N = 3200, items = [];
      for (let i = 0; i < N; i++) items.push({ lat: Math.random() * 140 - 65, lon: Math.random() * 360 - 180, alt: 0.012, size: 2.2, color: '#9fe8ff', age: Math.random() * 120 });
      setLayer('_vento', items, { kind: 'sat', additive: true, order: 2 });
      wind = { field, items };
    }
    function windAt(f, lat, lon) {
      const { lat0, lon0, dlat, dlon, nlat, nlon, u, v } = f;
      let x = (lon - lon0) / dlon; x = ((x % nlon) + nlon) % nlon; const y = Math.max(0, Math.min(nlat - 1.001, (lat - lat0) / dlat));
      const x0 = Math.floor(x), y0 = Math.floor(y), x1 = (x0 + 1) % nlon, y1 = Math.min(nlat - 1, y0 + 1), fx = x - x0, fy = y - y0;
      const g = (A, yy, xx) => A[yy * nlon + xx] || 0;
      const bl = A => (g(A, y0, x0) * (1 - fx) + g(A, y0, x1) * fx) * (1 - fy) + (g(A, y1, x0) * (1 - fx) + g(A, y1, x1) * fx) * fy;
      return [bl(u), bl(v)];
    }
    const windCol = new THREE.Color();
    function stepWind(dt) {
      if (!wind || !layers._vento) return;
      const L = layers._vento, a = L.pts.geometry.attributes.position, ca = L.pts.geometry.attributes.color;
      for (let i = 0; i < wind.items.length; i++) {
        const p = wind.items[i];
        p.age -= dt * 60;
        if (p.age < 0 || p.lat > 72 || p.lat < -70) { p.lat = Math.random() * 136 - 64; p.lon = Math.random() * 360 - 180; p.age = 60 + Math.random() * 120; }
        const [u, v] = windAt(wind.field, p.lat, p.lon);
        const k = dt * 0.055;
        p.lat += v * k; p.lon += u * k / Math.max(0.2, Math.cos(p.lat * D2R));
        if (p.lon > 180) p.lon -= 360; if (p.lon < -180) p.lon += 360;
        const vv = ll2v(p.lat, p.lon, R * 1.012);
        a.array[i * 3] = vv.x; a.array[i * 3 + 1] = vv.y; a.array[i * 3 + 2] = vv.z;
        const sp = Math.hypot(u, v);
        windCol.setHSL(0.58 - Math.min(0.5, sp / 70), 0.9, 0.62 + Math.min(0.3, sp / 120));
        ca.array[i * 3] = windCol.r; ca.array[i * 3 + 1] = windCol.g; ca.array[i * 3 + 2] = windCol.b;
      }
      a.needsUpdate = true; ca.needsUpdate = true;
    }

    /* marcador de foco */
    const focus = new THREE.Group(); world.add(focus); focus.visible = false;
    {
      const ringM = new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
      for (let i = 0; i < 2; i++) { const r = new THREE.Mesh(new THREE.RingGeometry(1.6 + i * 1.8, 2.0 + i * 1.8, 48), ringM.clone()); r.userData.i = i; focus.add(r); }
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.8, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, depthWrite: false })); focus.add(dot);
    }
    function setFocus(lat, lon) {
      if (lat == null) { focus.visible = false; return; }
      const v = ll2v(lat, lon, R * 1.006); focus.position.copy(v); focus.lookAt(v.clone().multiplyScalar(2)); focus.visible = true; focus.userData.ll = [lat, lon];
    }

    /* câmera orbital */
    const cam = { lat: -12, lon: -52, dist: 330, tLat: -12, tLon: -52, tDist: 330, vLon: 0, vLat: 0, auto: true };
    function place() {
      const v = ll2v(cam.lat, cam.lon, cam.dist);
      camera.position.copy(v); camera.lookAt(0, 0, 0);
    }
    let drag = null, moved = 0, lastInteract = 0;
    const pts0 = new Map();
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); pts0.set(e.pointerId, { x: e.clientX, y: e.clientY }); drag = { x: e.clientX, y: e.clientY, t: performance.now() }; moved = 0; cam.auto = false; lastInteract = performance.now(); });
    canvas.addEventListener('pointermove', e => {
      if (!pts0.has(e.pointerId)) return;
      const prev = pts0.get(e.pointerId);
      if (pts0.size === 2) {
        const [a, b] = Array.from(pts0.values()); const d0 = Math.hypot(a.x - b.x, a.y - b.y);
        pts0.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [c, d] = Array.from(pts0.values()); const d1 = Math.hypot(c.x - d.x, c.y - d.y);
        if (d0 > 0) cam.tDist = Math.max(R * 1.25, Math.min(1100, cam.tDist * d0 / d1));
        moved += 10; return;
      }
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      pts0.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved += Math.abs(dx) + Math.abs(dy);
      const s = 0.22 * (cam.dist - R) / 230;
      cam.tLon -= dx * s; cam.tLat = Math.max(-80, Math.min(80, cam.tLat + dy * s));
      cam.vLon = -dx * s; cam.vLat = dy * s;
      lastInteract = performance.now();
    });
    const up = e => {
      const had = pts0.has(e.pointerId); pts0.delete(e.pointerId);
      if (had && moved < 6 && drag) pick(e.clientX, e.clientY);
      if (!pts0.size) drag = null;
    };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', e => { e.preventDefault(); cam.tDist = Math.max(R * 1.25, Math.min(1100, cam.tDist * (1 + Math.sign(e.deltaY) * 0.12))); cam.auto = false; lastInteract = performance.now(); }, { passive: false });

    /* escolha por clique */
    const tmpV = new THREE.Vector3();
    function pick(cx, cy) {
      const rect = canvas.getBoundingClientRect();
      const x = cx - rect.left, y = cy - rect.top;
      const camN = camera.position.clone().normalize();
      let best = null, bd = 14 * 14;
      for (const id in layers) {
        const L = layers[id]; if (!L.visible || !L.pts.visible || L.o.pick === false) continue;
        const a = L.pts.geometry.attributes.position.array;
        for (let i = 0; i < L.items.length; i++) {
          tmpV.set(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
          if (tmpV.clone().normalize().dot(camN) < 0.05) continue;
          tmpV.project(camera);
          const sx = (tmpV.x + 1) / 2 * rect.width, sy = (1 - tmpV.y) / 2 * rect.height;
          const d = (sx - x) ** 2 + (sy - y) ** 2;
          if (d < bd) { bd = d; best = { layer: id, item: L.items[i], index: i }; }
        }
      }
      if (best) { if (opts.onPick) opts.onPick(best); return; }
      // clique no globo: devolve a coordenada
      const ndc = new THREE.Vector2(x / rect.width * 2 - 1, -(y / rect.height) * 2 + 1);
      const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, camera);
      const hit = rc.intersectObject(globe)[0];
      if (hit && opts.onGround) { const p = hit.point.clone().applyMatrix4(new THREE.Matrix4().copy(world.matrixWorld).invert()).normalize(); const lat = 90 - Math.acos(p.y) / D2R; let lon = Math.atan2(p.z, -p.x) / D2R - 180; if (lon < -180) lon += 360; opts.onGround({ lat, lon }); }
    }

    function flyTo(lat, lon, dist) { cam.tLat = Math.max(-80, Math.min(80, lat)); let d = lon - cam.lon; d = ((d + 540) % 360) - 180; cam.tLon = cam.lon + d; if (dist) cam.tDist = dist; cam.auto = false; lastInteract = performance.now(); }
    function screenOf(lat, lon, alt) {
      const v = ll2v(lat, lon, R * (1 + (alt || 0)));
      const vis = v.clone().normalize().dot(camera.position.clone().normalize()) > 0.08;
      v.project(camera);
      const rect = canvas.getBoundingClientRect();
      return { x: (v.x + 1) / 2 * rect.width, y: (1 - v.y) / 2 * rect.height, vis };
    }

    /* laço */
    let W0 = 0, H0 = 0, running = true, last = performance.now(), visible = true;
    function resize() {
      const w = canvas.clientWidth || canvas.parentElement.clientWidth, h = canvas.clientHeight || canvas.parentElement.clientHeight;
      if (!w || !h || (w === W0 && h === H0)) return;
      W0 = w; H0 = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
      for (const id in layers) layers[id].pts.material.uniforms.k.value = 300 * h / 900;
    }
    function frame(t) {
      if (!running) return;
      requestAnimationFrame(frame);
      if (!visible) return;
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      resize();
      timeU.value = t / 1000;
      if (cam.auto || performance.now() - lastInteract > 25000) { cam.auto = true; cam.tLon -= dt * 2.2; }
      if (!drag) { cam.tLon += cam.vLon; cam.tLat = Math.max(-80, Math.min(80, cam.tLat + cam.vLat)); cam.vLon *= 0.92; cam.vLat *= 0.92; }
      const e = 1 - Math.pow(0.0018, dt);
      cam.lat += (cam.tLat - cam.lat) * e; cam.lon += (cam.tLon - cam.lon) * e; cam.dist += (cam.tDist - cam.dist) * e;
      place();
      const s = sunLatLon(new Date()); sunU.value.copy(ll2v(s.lat, s.lon, 1).normalize());
      if (focus.visible) focus.children.forEach(ch => { if (ch.userData.i != null) { const k = 1 + ((t / 1000 * 0.8 + ch.userData.i * 0.5) % 1) * 1.6; ch.scale.setScalar(k); ch.material.opacity = 0.9 * (1 - ((t / 1000 * 0.8 + ch.userData.i * 0.5) % 1)); } });
      stepWind(dt);
      renderer.render(scene, camera);
      if (opts.onFrame) opts.onFrame();
    }
    requestAnimationFrame(frame);

    return {
      R, ll2v, setGeo, setStyle, overlay, setLayer, moveLayer, removeLayer, setWind, setFocus, flyTo, screenOf, resize,
      show(id, v) { if (layers[id]) { layers[id].visible = v; layers[id].pts.visible = v; } },
      has: id => !!layers[id],
      style: () => style,
      cam: () => ({ lat: cam.lat, lon: ((cam.lon + 540) % 360) - 180, dist: cam.dist }),
      setVisible(v) { visible = v; if (v) { last = performance.now(); W0 = 0; } },
      zoom(f) { cam.tDist = Math.max(R * 1.25, Math.min(1100, cam.tDist * f)); cam.auto = false; lastInteract = performance.now(); },
      spin(on) { cam.auto = on; },
      destroy() { running = false; renderer.dispose(); },
    };
  };
  O.globeUtil = { ll2v, sunLatLon };
})();
