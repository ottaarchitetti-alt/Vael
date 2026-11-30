// Fondali della battaglia 2D: cielo con stelle e nuvole, tre piani di monti, terreno dettagliato per bioma,
// e il Sole Spezzato animato (schegge che si separano, crepe di lava, raggi, frammenti in orbita).
// Tutto disegnato a pixel alla risoluzione nativa della scena, con retinatura Bayer come nei fondali a 16 bit.
import { decor, shade, mix } from './pixel.js';
import { BIOMES, ACTS } from '/shared/data/mythic.js';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16);
const by = (X, Y) => BAYER[(Y & 3) * 4 + (X & 3)];
const TAU = Math.PI * 2;
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const toHex = (c) => (c.startsWith('#') ? c : '#' + c.match(/\d+/g).slice(0, 3).map((v) => (+v).toString(16).padStart(2, '0')).join(''));
const sh = (c, f) => toHex(shade(toHex(c), f));
const css = (rgb, a = 1) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;

// rumore a valori, liscio, con seme: macchie di colore sul terreno e profili dei monti
function makeNoise(seed) {
  const h = (ix, iy) => { const s = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y = 0) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = sm(x - ix), fy = sm(y - iy);
    const a = h(ix, iy), b = h(ix + 1, iy), c = h(ix, iy + 1), d = h(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

const GRASSY = new Set(['prato', 'bosco', 'palude', 'colline']);
const SUN_RAMP = ['#fffbe8', '#fff0b4', '#ffd780', '#ffb24c', '#f27c32', '#c2482a', '#7a2420'].map(hexRgb);

export function buildBackdrop(W, H, biome, act) {
  const bd = BIOMES[biome] && !BIOMES[biome].blocked ? BIOMES[biome] : BIOMES.prato;
  const key = BIOMES[biome] && !BIOMES[biome].blocked ? biome : 'prato';
  const A = ACTS[act] || ACTS[1];
  let seed = 11 + key.length * 7 + act * 13;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const noise = makeNoise(seed);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  const hz = Math.round(H * 0.31);
  const img = x.createImageData(W, H), d = img.data;
  const put = (X, Y, rgb) => { const i = (Y * W + X) * 4; d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = 255; };
  const ramp = (stops, n) => { const out = []; for (let i = 0; i < n; i++) { const f = (i / (n - 1)) * (stops.length - 1); const k = Math.min(stops.length - 2, Math.floor(f)); out.push(hexRgb(mix(stops[k], stops[k + 1], f - k))); } return out; };

  // ---------- cielo e tre piani di monti, in un solo passaggio sui pixel ----------
  const sky = ramp([A.sky[0], A.sky[0], A.sky[1], A.sky[2]], 10);
  const star = hexRgb('#d8d0ec'), star2 = hexRgb(mix('#d8d0ec', A.sky[0], 0.5));
  const L = [ // lontani, medi, colline vicine: più vicino = più scuro e meno velato
    { base: 0.27, amp: 0.2, f: 2, col: mix(mix(A.sky[1], A.fog, 0.45), A.sky[2], 0.12) },
    { base: 0.15, amp: 0.13, f: 3, col: mix(A.sky[0], A.fog, 0.5) },
    { base: 0.05, amp: 0.05, f: 5, col: mix(sh(bd.top[2], -0.45), A.fog, 0.45) },
  ];
  const tops = L.map((l, li) => {
    const ph = rnd() * TAU, ph2 = rnd() * TAU;
    return Float32Array.from({ length: W }, (_, X) => {
      const u = X / W;
      const ridge = (Math.sin(u * TAU * l.f + ph) * 0.5 + 0.5) * 0.6 + Math.abs(Math.sin(u * TAU * l.f * 2.3 + ph2)) * 0.4;
      const jag = noise(X / (6 + li * 4), li * 9) * 0.25;
      return hz - hz * l.base - (ridge + jag) * hz * l.amp;
    });
  });
  const lc = L.map((l) => ({ body: hexRgb(l.col), rim: hexRgb(mix(l.col, A.sky[2], 0.45)), fog: hexRgb(mix(l.col, A.fog, 0.55)) }));
  for (let Y = 0; Y < hz; Y++) {
    for (let X = 0; X < W; X++) {
      let li = -1;
      for (let k = 2; k >= 0; k--) if (Y >= tops[k][X]) { li = k; break; }
      if (li < 0) {
        const v = (Y / hz) * (sky.length - 1);
        let col = sky[Math.min(sky.length - 1, Math.floor(v + by(X, Y)))];
        // stelle nella parte alta, più rade verso l'orizzonte
        if (Y < hz * 0.55) { const s = noise(X * 3.7, Y * 3.1) * noise(X * 0.9 + 50, Y * 1.3); if (s > 0.86 - Y / hz * 0.1) col = s > 0.92 ? star : star2; }
        put(X, Y, col);
        continue;
      }
      const top = tops[li][X], C = lc[li];
      // costa illuminata dal sole (a sinistra): il pendio che sale verso destra prende luce
      const lit = X > 0 && tops[li][X] < tops[li][X - 1] - 0.15 && Y - top < 2;
      const fogK = (Y - top) / Math.max(1, hz - top);
      put(X, Y, lit ? C.rim : by(X, Y) < fogK * (li === 2 ? 0.35 : 0.75) ? C.fog : C.body);
    }
  }

  // ---------- terreno: rampa in prospettiva con macchie di colore ----------
  const top = bd.top;
  const ground = ramp([mix(top[1], A.fog, 0.55), mix(top[1], A.fog, 0.2), top[0], top[2], sh(top[2], -0.35)], 9);
  for (let Y = hz; Y < H; Y++) {
    const depth = (Y - hz) / (H - hz);
    const v = Math.pow(depth, 0.8) * (ground.length - 1);
    const sx = 16 + depth * 46, sy = 4 + depth * 15;
    for (let X = 0; X < W; X++) {
      const n = noise(X / sx, (Y - hz) / sy + 200) - 0.5 + (noise(X / 5, (Y - hz) / 2 + 400) - 0.5) * 0.35;
      put(X, Y, ground[Math.max(0, Math.min(ground.length - 1, Math.floor(v + n * 1.6 + by(X, Y))))]);
    }
  }
  x.putImageData(img, 0, 0);

  // solchi in prospettiva
  for (let i = 1; i < 14; i++) {
    const Y = Math.round(hz + (H - hz) * Math.pow(i / 14, 1.9));
    x.fillStyle = sh(top[2], -0.18); x.globalAlpha = 0.35;
    for (let X = (i * 3) % 4; X < W; X += 2) x.fillRect(X, Y, 1, 1);
  }
  x.globalAlpha = 1;

  const lite = hexRgb(top[3]), dark = hexRgb(sh(top[2], -0.32)), darker = hexRgb(sh(top[2], -0.5));
  const at = (density) => { const depth = Math.pow(rnd(), 0.7); return { depth, X: Math.floor(rnd() * W), Y: Math.round(hz + 3 + depth * (H - hz - 3)), s: 1 + Math.floor(depth * density) }; };
  const px = (X, Y, rgb, w = 1, h = 1) => { x.fillStyle = css(rgb); x.fillRect(Math.round(X), Math.round(Y), w, h); };

  // pietre con luce in alto a sinistra e ombra a terra
  const stone = hexRgb(mix(top[2], '#6e6874', 0.55)), stoneHi = hexRgb(mix(top[3], '#c8c0b8', 0.5)), stoneLo = hexRgb(mix(top[2], '#2a2630', 0.6));
  const rock = (X, Y, w) => {
    const h = Math.max(2, Math.round(w * 0.55));
    x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(X - Math.round(w / 2), Y + 1, w + 2, 1);
    for (let yy = 0; yy < h; yy++) {
      const tt = (yy + 0.5) / h, ww = Math.max(1, Math.round((w / 2) * Math.sqrt(1 - (1 - tt) * (1 - tt))));
      const Yr = Y - h + 1 + yy;
      px(X - ww, Yr, stone, ww * 2, 1);
      px(X + ww - 1, Yr, stoneLo);
      if (yy < h / 2) px(X - ww, Yr, stoneHi, Math.max(1, Math.round(ww * 0.6)), 1);
    }
  };
  const nRocks = key === 'palude' ? W / 40 : key === 'rovine' || key === 'cenere' || key === 'colline' ? W / 10 : W / 18;
  for (let k = 0; k < nRocks; k++) { const p = at(5); rock(p.X, p.Y, 2 + Math.round(p.depth * 7 * (0.6 + rnd() * 0.6))); }

  // ciuffi d'erba: tre fili, scuri alla base e chiari in punta
  const tuft = (X, Y, s, lo, hi) => {
    for (const b of [-1, 0, 1]) {
      const h = s + (b === 0 ? 1 : 0) + (rnd() < 0.3 ? 1 : 0);
      for (let i = 0; i < h; i++) px(X + b * Math.floor((i / Math.max(1, h - 1)) * (s > 2 ? 2 : 1)), Y - i, i < h / 2 ? lo : hi);
    }
  };
  const glows = []; // punti di brace che pulsano (crepe nella cenere)
  if (GRASSY.has(key)) {
    const lo = key === 'colline' ? hexRgb(sh(top[2], -0.25)) : dark, hi = key === 'colline' ? hexRgb(mix(top[3], '#e8d8a0', 0.4)) : lite;
    for (let k = 0; k < W * 1.3; k++) { const p = at(3.5); tuft(p.X, p.Y, p.s, lo, hi); }
  } else {
    for (let k = 0; k < W * 1.2; k++) { const p = at(2.5); px(p.X, p.Y, rnd() < 0.5 ? lite : dark, p.s, 1); }
  }
  if (key === 'prato') {
    const fl = ['#e8c8d8', '#f0e09a', '#c8d8f0', '#ffffff'].map(hexRgb);
    for (let k = 0; k < W / 3; k++) { const p = at(2); px(p.X, p.Y + 1, darker); px(p.X, p.Y, fl[Math.floor(rnd() * fl.length)], p.depth > 0.6 ? 2 : 1, 1); }
  }
  if (key === 'bosco') {
    const lv = ['#8a5a2a', '#a8702a', '#6a4a22', '#5a6a2a'].map(hexRgb);
    for (let k = 0; k < W * 0.8; k++) { const p = at(2); px(p.X, p.Y, lv[Math.floor(rnd() * lv.length)], p.s, 1); }
  }
  if (key === 'palude') { // pozze che riflettono il cielo
    const refl = hexRgb(mix(A.sky[1], A.fog, 0.35)), hi = hexRgb(mix(A.sky[2], A.sky[1], 0.4)), rim = hexRgb(sh(top[2], -0.45));
    for (let k = 0; k < W / 26; k++) {
      const p = at(1), w = Math.round(6 + p.depth * 26), h = Math.max(1, Math.round(w * 0.18));
      for (let yy = -h; yy <= h; yy++) { const ww = Math.round(w * Math.sqrt(1 - (yy * yy) / (h * h + 0.5))); px(p.X - ww, p.Y + yy, yy === h ? rim : refl, ww * 2, 1); }
      px(p.X - Math.round(w * 0.5), p.Y - h + 1, hi, Math.round(w * 0.6), 1);
    }
  }
  if (key === 'bosco_morto') { // rami secchi e ossa
    const tw = hexRgb('#3a2c22'), bone = hexRgb('#d8d0c0');
    for (let k = 0; k < W / 9; k++) {
      const p = at(2), n = 3 + Math.floor(p.depth * 5), dir = rnd() < 0.5 ? -1 : 1;
      for (let i = 0; i < n; i++) px(p.X + i, p.Y + Math.round(i * 0.4 * dir), tw);
    }
    for (let k = 0; k < W / 70; k++) { const p = at(2); px(p.X, p.Y, bone, 3 + Math.round(p.depth * 3), 1); px(p.X - 1, p.Y - 1, bone); px(p.X - 1, p.Y + 1, bone); }
  }
  if (key === 'cenere') { // crepe, alcune con la brace sotto
    const crack = hexRgb('#241e20'), ember = hexRgb('#c8481e');
    for (let k = 0; k < W / 14; k++) {
      const p = at(1), hot = rnd() < 0.35, n = 5 + Math.floor(p.depth * 14);
      let X = p.X, Y = p.Y;
      for (let i = 0; i < n; i++) {
        px(X, Y, hot && i > 1 && i < n - 2 ? ember : crack);
        if (hot && i === Math.floor(n / 2) && glows.length < 14) glows.push({ x: X, y: Y, p: rnd() * TAU });
        X += rnd() < 0.8 ? (rnd() < 0.5 ? 1 : -1) * (p.depth > 0.5 ? 2 : 1) : 0; if (rnd() < 0.3) Y += rnd() < 0.5 ? 1 : -1;
      }
    }
  }
  if (key === 'rovine') { // lastricato antico in prospettiva, con lastre mancanti e muschio
    const line = hexRgb(sh(top[2], -0.35)), edge = hexRgb(mix(top[3], '#e0d8c8', 0.4)), moss = hexRgb('#5a6a3a');
    for (let r = 0; r < 9; r++) {
      const d0 = 0.18 + r * 0.09, Y = Math.round(hz + (H - hz) * Math.pow(d0, 1.3)), rh = Math.round(3 + d0 * 10), tw = Math.round(10 + d0 * 30);
      for (let X = -((r * 7) % tw); X < W; X += tw) {
        // il lastricato sopravvive solo a chiazze; dentro le chiazze alcune lastre mancano
        if (noise(X / 60 + 30, r * 0.45) < 0.52 || rnd() < 0.2) continue;
        px(X, Y, edge, tw - 1, 1); px(X, Y + 1, edge, 1, rh - 1); px(X, Y + rh, line, tw, 1); px(X + tw - 1, Y, line, 1, rh + 1);
        if (rnd() < 0.3) px(X + Math.floor(rnd() * tw), Y + Math.floor(rnd() * rh), moss, 2, 1);
      }
    }
  }

  // ---------- orizzonte: decorazioni velate dalla foschia, eventuale torre-lanterna lontana ----------
  const kinds = bd.decor.length ? bd.decor : ['rock', 'bush'];
  const tintTo = (src, col, a) => { const t = document.createElement('canvas'); t.width = src.width; t.height = src.height; const tx = t.getContext('2d'); tx.drawImage(src, 0, 0); tx.globalCompositeOperation = 'source-atop'; tx.globalAlpha = a; tx.fillStyle = col; tx.fillRect(0, 0, t.width, t.height); return t; };
  let landmark = null;
  if (rnd() < 0.7) { // torre di una lanterna morente sul piano medio
    const X0 = Math.round(W * (0.5 + rnd() * 0.32)), base = Math.round(tops[1][X0]) + 2, th = Math.round(hz * 0.2);
    x.fillStyle = L[1].col;
    x.fillRect(X0 - 2, base - th, 5, th);
    x.fillRect(X0 - 3, base - th - 1, 7, 2);
    x.fillRect(X0 - 2, base - th - 6, 1, 5); x.fillRect(X0 + 2, base - th - 6, 1, 5); x.fillRect(X0 - 2, base - th - 7, 5, 1);
    x.fillRect(X0, base - th - 9, 1, 2);
    x.fillRect(X0 + 3, base - th + 3, 1, 2); x.fillRect(X0 - 3, base - th + 6, 1, 1); // muratura sbrecciata
    landmark = { x: X0, y: base - th - 4 };
  }
  for (let X = Math.floor(rnd() * 20); X < W + 10; X += 26 + Math.floor(rnd() * 48)) {
    const sp = tintTo(decor(kinds[Math.floor(rnd() * kinds.length)], Math.floor(rnd() * 3)), A.fog, 0.45);
    x.drawImage(sp, X - Math.round(sp.width / 2), hz + 3 - sp.height + Math.floor(rnd() * 3));
  }
  for (const [X, flip] of [[-6, false], [W + 6, true]]) { // due quinte in primo piano ai lati
    const sp = tintTo(decor(kinds[Math.floor(rnd() * kinds.length)], 1), '#000000', 0.35);
    x.save(); x.translate(X, 0); if (flip) x.scale(-1, 1);
    x.drawImage(sp, -Math.round(sp.width / 3), Math.round(H * 0.44) - sp.height);
    x.restore();
  }

  // bordo inferiore più scuro, retinato: dà profondità e stacca le schede del gruppo
  const Y0 = Math.round(H * 0.8), vg = x.getImageData(0, Y0, W, H - Y0), vd = vg.data;
  for (let Y = 0; Y < H - Y0; Y++) {
    const f = Y / (H - Y0);
    for (let X = 0; X < W; X++) { const k = 1 - 0.42 * f - (by(X, Y) < f ? 0.08 : 0), i = (Y * W + X) * 4; vd[i] *= k; vd[i + 1] *= k; vd[i + 2] *= k; }
  }
  x.putImageData(vg, 0, Y0);

  // ---------- strati animati ----------
  const clouds = [cloudLayer(W, hz, Math.round(W / 140) + 2, 0.08, 0.26, 0.7, A, rnd), cloudLayer(W, hz, Math.round(W / 170) + 2, 0.22, 0.36, 1, A, rnd)];
  const fog = fogBand(W, A);
  const R = Math.max(10, Math.round(hz * 0.1));
  return {
    bg: c, horizon: hz, W, H, glows, landmark,
    sun: { x: Math.round(W * 0.13), y: Math.round(hz * 0.47), R }, sunEmbers: [],
    clouds: [{ cv: clouds[0], speed: 1.6, a: 0.55 }, { cv: clouds[1], speed: 3.4, a: 0.85 }],
    fog: [{ cv: fog, y: hz - 7, speed: 5, a: 0.35 }, { cv: fog, y: hz + 4, speed: -3.5, a: 0.22 }],
    embers: Array.from({ length: Math.round(W / 9) }, () => ({ x: rnd() * W, y: rnd() * H, v: 4 + rnd() * 8, p: rnd() * 6 })),
    emberCol: A.sky[2],
  };
}

// nuvole allungate, ripetibili in orizzontale, illuminate dal basso dal crepuscolo
function cloudLayer(W, hz, n, y0, y1, size, A, rnd) {
  const c = document.createElement('canvas'); c.width = W; c.height = hz;
  const x = c.getContext('2d'), img = x.createImageData(W, hz), d = img.data;
  const body = hexRgb(mix(A.sky[1], A.sky[0], 0.4)), topc = hexRgb(mix(A.sky[0], A.sky[1], 0.35)), lit = hexRgb(mix(A.sky[2], A.sky[1], 0.3));
  for (let k = 0; k < n; k++) {
    const cx = rnd() * W, cy = hz * (y0 + rnd() * (y1 - y0));
    const puffs = Array.from({ length: 3 + Math.floor(rnd() * 3) }, () => ({ dx: (rnd() - 0.5) * 50 * size, dy: (rnd() - 0.5) * 3 * size, w: (12 + rnd() * 18) * size, h: (2.5 + rnd() * 3.5) * size }));
    const hw = 50 * size, hh = 8 * size;
    for (let yy = Math.floor(-hh); yy <= hh; yy++) {
      const Y = Math.round(cy + yy); if (Y < 0 || Y >= hz) continue;
      for (let xx = Math.floor(-hw); xx <= hw; xx++) {
        let v = 0, ph = 0;
        for (const p of puffs) { const q = 1 - ((xx - p.dx) / p.w) ** 2 - ((yy - p.dy) / p.h) ** 2; if (q > v) { v = q; ph = (yy - p.dy) / p.h; } }
        if (v <= 0) continue;
        const X = ((Math.round(cx + xx) % W) + W) % W;
        if (v < 0.3 && by(X, Y) > v * 3.3) continue; // bordo sfrangiato
        const col = ph > 0.3 ? lit : ph < -0.45 ? topc : body, i = (Y * W + X) * 4;
        d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
      }
    }
  }
  x.putImageData(img, 0, 0);
  return c;
}

// banco di nebbia basso, retinato, ripetibile in orizzontale
function fogBand(W, A) {
  const c = document.createElement('canvas'), Hh = 14; c.width = W; c.height = Hh;
  const x = c.getContext('2d'), img = x.createImageData(W, Hh), d = img.data, col = hexRgb(mix(A.fog, '#c8c0d8', 0.25));
  for (let Y = 0; Y < Hh; Y++) for (let X = 0; X < W; X++) {
    const u = (X / W) * TAU, dens = (1 - Math.abs(Y - Hh / 2) / (Hh / 2)) * (0.55 + 0.45 * Math.sin(u * 3 + 1) * Math.sin(u * 7 + 2));
    if (by(X, Y) < dens * 0.75) { const i = (Y * W + X) * 4; d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255; }
  }
  x.putImageData(img, 0, 0);
  return c;
}

// ---------- disegno a ogni fotogramma ----------
export function drawBackdropAnim(ctx, sc, t, dt, light) {
  drawSun(ctx, sc, t, dt, light);
  for (const L of sc.clouds) scroll(ctx, L.cv, 0, t * L.speed, L.a, sc.W);
  for (const F of sc.fog) scroll(ctx, F.cv, F.y, t * F.speed, F.a, sc.W);
  // la lanterna lontana sfarfalla e a tratti quasi si spegne
  if (sc.landmark) {
    const on = Math.sin(t * 13) + Math.sin(t * 7.3) + Math.sin(t * 2.1) > -1.2 ? 1 : 0.25;
    ctx.fillStyle = on > 0.5 ? '#ffd27a' : '#8a4a20'; ctx.fillRect(sc.landmark.x - 1, sc.landmark.y - 1, 3, 3);
    ctx.fillStyle = '#fff6d0'; if (on > 0.5) ctx.fillRect(sc.landmark.x, sc.landmark.y, 1, 1);
    light(sc.landmark.x + 0.5, sc.landmark.y + 0.5, 9, '#ffb547', 0.35 * on);
  }
  // braci che pulsano nelle crepe della cenere
  for (const g of sc.glows) {
    const k = 0.5 + 0.5 * Math.sin(t * 2.2 + g.p);
    ctx.fillStyle = k > 0.6 ? '#ffb040' : '#ff6a20'; ctx.fillRect(g.x, g.y, 1, 1);
    light(g.x + 0.5, g.y + 0.5, 5, '#ff6a20', 0.3 * k);
  }
}

function scroll(ctx, cv, y, off, a, W) {
  const o = ((off % W) + W) % W;
  ctx.globalAlpha = a;
  ctx.drawImage(cv, Math.round(o - W), y); ctx.drawImage(cv, Math.round(o), y);
  ctx.globalAlpha = 1;
}

// Il Sole Spezzato: cinque schegge che si allontanano e si riavvicinano piano, con la lava che pulsa nelle crepe.
// Disegnato pixel per pixel su una piccola tela a ogni fotogramma.
function drawSun(ctx, sc, t, dt, light) {
  const { x: cx0, y: cy0, R } = sc.sun;
  const pad = 22, D = R * 2 + pad * 2, C = D / 2;
  if (!sc.sunCv || sc.sunCv.width !== D) { sc.sunCv = document.createElement('canvas'); sc.sunCv.width = sc.sunCv.height = D; sc.sunCtx = sc.sunCv.getContext('2d'); sc.sunImg = sc.sunCtx.createImageData(D, D); }
  const img = sc.sunImg, d = img.data;
  d.fill(0);
  const set = (X, Y, rgb, a = 255) => { X |= 0; Y |= 0; if (X < 0 || Y < 0 || X >= D || Y >= D) return; const i = (Y * D + X) * 4; if (d[i + 3] >= a) return; d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = a; };
  const rot = t * 0.05;
  const B = [0, 1.35, 2.55, 3.95, 5.15, TAU];
  const sh5 = B.slice(0, 5).map((b, i) => {
    const mid = (b + B[i + 1]) / 2 + rot;
    let g = 0.55 + 0.4 * Math.sin(t * 0.6 + i * 1.9);
    if (i === 3) g += 1.8 + 1.4 * Math.sin(t * 0.35); // la scheggia che si sta staccando
    return { ox: Math.cos(mid) * g, oy: Math.sin(mid) * g, a0: b, a1: B[i + 1] };
  });
  const IMP = [-R * 0.22, R * 0.18];
  const jag = (k, r) => (k % 5 === 0 ? 0 : 0.16 * Math.sin(r * 0.95 + k * 3.1) + 0.09 * Math.sin(r * 2.3 + k * 1.7));
  const lava = hexRgb('#ff5a1e'), lavaHot = hexRgb('#ffd890'), lavaDark = hexRgb('#5a1420'), corona = hexRgb('#ffb547');
  const pulse = 0.65 + 0.35 * Math.sin(t * 2.6);
  for (let Y = 0; Y < D; Y++) {
    for (let X = 0; X < D; X++) {
      const dx = X - C + 0.5, dy = Y - C + 0.5, r0 = Math.hypot(dx, dy);
      if (r0 > R + 7) continue;
      let hit = -1, hx = 0, hy = 0, hr = 0, edgeA = 9;
      for (let i = 0; i < 5; i++) {
        const S = sh5[i], qx = dx - S.ox, qy = dy - S.oy, r = Math.hypot(qx, qy);
        if (r > R) continue;
        // l'angolo si misura dal punto d'impatto (fuori centro) e i bordi delle schegge sono frastagliati
        const ix = qx - IMP[0], iy = qy - IMP[1], ri = Math.hypot(ix, iy);
        let a = Math.atan2(iy, ix) - rot; a = ((a % TAU) + TAU) % TAU;
        const j0 = jag(i, ri), j1 = jag(i + 1, ri);
        const a0 = S.a0 + j0, a1 = S.a1 + (i === 4 ? jag(0, ri) : j1);
        if (a >= a0 && a < a1) { hit = i; hx = qx; hy = qy; hr = r; edgeA = Math.min(a - a0, a1 - a) * ri; break; }
      }
      if (hit >= 0) {
        // superficie che ribolle, più scura verso il bordo e lungo i tagli delle schegge
        const boil = Math.sin(hx * 0.9 + t * 2.1 + hit) * Math.sin(hy * 0.8 - t * 1.7) * 0.6;
        let idx = (hr / R) ** 2 * 4.2 + boil + by(X, Y) * 0.9 - 0.2;
        if (R - hr < 1.1 || edgeA < 1) idx = 5 + (edgeA < 0.5 ? 0.6 : 0);
        set(X, Y, SUN_RAMP[Math.max(0, Math.min(6, Math.floor(idx)))]);
      } else if (r0 <= R + 0.6) {
        // crepa: si vede la lava del cuore, che pulsa
        const k = r0 / R, glow = pulse * (0.75 + 0.25 * Math.sin(t * 5 + r0));
        set(X, Y, by(X, Y) < glow ? (k < 0.55 ? lavaHot : lava) : lavaDark);
      } else {
        // corona tremolante attorno al disco
        const f = (1 - (r0 - R) / 7) * (0.5 + 0.18 * Math.sin(t * 2 + Math.atan2(dy, dx) * 3));
        if (by(X, Y) < f * 0.75) set(X, Y, corona, Math.round(150 * f + 40));
      }
    }
  }
  // raggi spezzati, di lunghezza variabile
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12 + rot * 0.6 + (i % 2) * 0.13, Lr = 3 + 8 * (0.5 + 0.5 * Math.sin(t * 1.1 + i * 2.3));
    for (let s = 0; s < Lr; s += 1) if ((s | 0) % 2 === 0) set(C + Math.cos(a) * (R + 3 + s), C + Math.sin(a) * (R + 3 + s), SUN_RAMP[2], Math.round(190 * (1 - s / Lr)));
  }
  // frammenti in orbita lenta, con una breve scia
  for (let j = 0; j < 4; j++) {
    const ang = j * 1.7 + t * (0.12 + j * 0.04), rr = R + 9 + j * 2.5;
    const fx = C + Math.cos(ang) * rr, fy = C + Math.sin(ang) * rr * 0.75;
    const tx = C + Math.cos(ang - 0.1) * rr, ty = C + Math.sin(ang - 0.1) * rr * 0.75;
    set(tx, ty, SUN_RAMP[5], 110);
    set(fx, fy, SUN_RAMP[2]); set(fx + 1, fy, SUN_RAMP[4]);
    if (j % 2 === 0) { set(fx, fy + 1, SUN_RAMP[5]); set(fx + 1, fy + 1, SUN_RAMP[6]); }
  }
  sc.sunCtx.putImageData(img, 0, 0);
  ctx.drawImage(sc.sunCv, Math.round(cx0 - C), Math.round(cy0 - C));
  // braci che gocciolano dalle crepe
  if (Math.random() < dt * 2.2) sc.sunEmbers.push({ x: cx0 + (Math.random() - 0.5) * R, y: cy0 + R * 0.5, vx: (Math.random() - 0.5) * 3, vy: 5 + Math.random() * 5, life: 2.4, max: 2.4 });
  for (const e of sc.sunEmbers) {
    e.life -= dt; e.x += e.vx * dt; e.y += e.vy * dt;
    const f = e.life / e.max;
    ctx.globalAlpha = Math.max(0, f); ctx.fillStyle = f > 0.6 ? '#ffd27a' : f > 0.3 ? '#ff8a3a' : '#a0402a';
    ctx.fillRect(Math.round(e.x), Math.round(e.y), 1, 1);
  }
  ctx.globalAlpha = 1;
  sc.sunEmbers = sc.sunEmbers.filter((e) => e.life > 0);
  light(cx0, cy0, R * 4.2, '#ff8a40', 0.15 + 0.04 * Math.sin(t * 1.3));
  light(cx0, cy0, R * 2, '#fff0b8', 0.2 * pulse + 0.05);
}
