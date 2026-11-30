// Illustrazione animata in testa alle finestre degli eventi: lo stesso fondale delle battaglie
// (Sole Spezzato che si muove, nuvole, nebbia, braci) inquadrato sull'orizzonte, con gli oggetti
// della scena in primo piano che si accendono e sfarfallano.
import { buildBackdrop, drawBackdropAnim } from './battlebg.js';
import { decor, ART, shade } from './pixel.js';

const W = 256, FULL_H = 124, CH = 64; // tela a bassa risoluzione, inquadratura 4:1 sull'orizzonte
const ART_BIOME = {
  road: 'prato', shrine: 'rovine', forest: 'bosco', merchant: 'prato', bridge: 'colline', crystal: 'colline', camp: 'bosco',
  ruins: 'rovine', moth: 'bosco_morto', river: 'palude', swamp: 'palude', well: 'prato', beacon: 'colline', town: 'prato',
  tower: 'bosco_morto', cathedral: 'cenere',
};
// oggetti che fanno luce: colore, raggio, intensità, altezza del punto luce (frazione dell'altezza), sfarfallio
const GLOW = {
  fire: ['#ff8a3a', 16, 0.55, 0.45, 1], lantern: ['#ffd27a', 11, 0.45, 0.3, 0.5], crystal: ['#7fd4ff', 15, 0.42, 0.4, 0.15],
  beacon: ['#ffb547', 12, 0.35, 0.12, 0.6], beaconLit: ['#ffd27a', 18, 0.55, 0.12, 0.6], shrine: ['#fff2b0', 13, 0.3, 0.35, 0.1],
  house: ['#ffb547', 7, 0.3, 0.62, 0.4], cathedral: ['#ff5c7a', 18, 0.32, 0.4, 0.2], castle: ['#7dff9a', 12, 0.25, 0.3, 0.3],
  mushroom: ['#b58bff', 6, 0.35, 0.4, 0.2],
};

const cache = new Map();
let cur = null, raf = 0, last = 0;

function build(art, biome, act) {
  const a = ART[art] || ART.road;
  const sc = buildBackdrop(W, FULL_H, biome || ART_BIOME[art] || 'prato', act || 1);
  // il sole nel tratto di cielo più libero tra gli oggetti
  const xs = [0.04, ...a.items.map((i) => i[2]).sort((p, q) => p - q), 0.96];
  let gap = [0.5, 0];
  for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] > gap[1]) gap = [(xs[i] + xs[i - 1]) / 2, xs[i] - xs[i - 1]];
  sc.sun.x = Math.round(W * gap[0]);
  sc.sun.y = Math.round(CH * 0.24);
  sc.sun.R = 9;
  // le braci salgono solo dentro l'inquadratura
  for (const e of sc.embers) e.y = Math.random() * CH;
  // tinta della scena (il cielo proprio dell'evento) e oggetti in primo piano, cotti sullo sfondo
  const bg = document.createElement('canvas'); bg.width = W; bg.height = CH;
  const x = bg.getContext('2d'); x.imageSmoothingEnabled = false;
  x.drawImage(sc.bg, 0, 0);
  const g = x.createLinearGradient(0, 0, 0, CH);
  g.addColorStop(0, a.sky[0]); g.addColorStop(1, a.sky[1]);
  x.globalCompositeOperation = 'soft-light'; x.globalAlpha = 0.55; x.fillStyle = g; x.fillRect(0, 0, W, CH);
  x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1;
  const fg = document.createElement('canvas'); fg.width = W; fg.height = CH;
  const f = fg.getContext('2d'); f.imageSmoothingEnabled = false;
  const glows = [];
  const base = CH - 15; // gli oggetti poggiano sopra la fascia del titolo
  for (const [k, v, fx] of a.items) {
    const d = decor(k, v);
    const s = Math.min(1, 36 / d.height);
    const w = Math.round(d.width * s), h = Math.round(d.height * s);
    const X = Math.round(W * fx - w / 2), Y = base - h;
    // ombra a terra e oggetto
    f.fillStyle = 'rgba(0,0,0,.35)'; f.fillRect(X + 2, base - 1, w - 4, 2);
    f.drawImage(d, X, Y, w, h);
    const gl = GLOW[k];
    if (gl) glows.push({ x: X + w / 2, y: Y + h * gl[3], col: gl[0], r: gl[1], a: gl[2], fl: gl[4], p: Math.random() * 6, fire: k === 'fire' });
  }
  // terreno in primo piano, scuro, su cui poggiano gli oggetti
  f.fillStyle = shade('#1a1418', 0.05); f.fillRect(0, base, W, CH - base);
  f.fillStyle = 'rgba(26,20,24,.6)'; f.fillRect(0, base - 1, W, 1);
  return { sc, bg, fg, glows, t: Math.random() * 40 };
}

function light(ctx, X, Y, r, col, al) {
  if (al <= 0.01) return;
  const n = parseInt(col.slice(1), 16), R = (n >> 16) & 255, G = (n >> 8) & 255, B = n & 255;
  const grad = ctx.createRadialGradient(X, Y, 0, X, Y, r);
  for (let i = 0; i < 4; i++) {
    const a = (al * (1 - i / 4) ** 2).toFixed(3);
    grad.addColorStop(i / 4, `rgba(${R},${G},${B},${a})`);
    grad.addColorStop((i + 1) / 4 - 0.001, `rgba(${R},${G},${B},${a})`);
  }
  grad.addColorStop(1, `rgba(${R},${G},${B},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(Math.floor(X - r), Math.floor(Y - r), Math.ceil(r * 2) + 1, Math.ceil(r * 2) + 1);
}

function frame(now) {
  raf = 0;
  if (!cur || !cur.cv.isConnected) { cur = null; return; }
  const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now;
  const s = cur.s; s.t += dt;
  const t = s.t, ctx = cur.ctx, sc = s.sc;
  const lights = [];
  const L = (lx, ly, r, col, al) => lights.push([lx, ly, r, col, al]);
  ctx.drawImage(s.bg, 0, 0);
  drawBackdropAnim(ctx, sc, t, dt, L);
  ctx.drawImage(s.fg, 0, 0);
  // braci che salgono davanti alla scena
  ctx.fillStyle = sc.emberCol;
  for (const m of sc.embers) {
    m.y -= m.v * dt * 0.6; if (m.y < 0) { m.y = CH; m.x = Math.random() * W; }
    ctx.globalAlpha = 0.45 + Math.sin(t * 3 + m.p) * 0.3;
    ctx.fillRect(Math.round(m.x + Math.sin(t + m.p) * 3), Math.round(m.y), 1, 1);
  }
  ctx.globalAlpha = 1;
  // fiammelle e luci degli oggetti
  for (const g of s.glows) {
    const k = 1 - g.fl * (0.5 + 0.5 * Math.sin(t * 9 + g.p) * Math.sin(t * 3.7 + g.p * 2));
    if (g.fire) {
      for (let i = 0; i < 3; i++) {
        const ph = (t * 14 + i * 4 + g.p * 5) % 9;
        ctx.fillStyle = i ? '#ffb040' : '#fff0b0';
        ctx.globalAlpha = 1 - ph / 9;
        ctx.fillRect(Math.round(g.x - 1 + Math.sin(t * 6 + i) * 1.5), Math.round(g.y - 2 - ph), 1, 1);
      }
      ctx.globalAlpha = 1;
    }
    L(g.x, g.y, g.r * (0.92 + 0.08 * k), g.col, g.a * k);
  }
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const l of lights) light(ctx, ...l);
  ctx.restore();
  raf = requestAnimationFrame(frame);
}

// monta l'illustrazione animata dentro `el` (l'intestazione della finestra);
// se la scena è la stessa di prima riusa la stessa tela, così l'animazione non riparte a ogni aggiornamento
export function mountEventScene(el, art, biome, act) {
  if (!el) return;
  const key = `${art}|${biome || ''}|${act || 1}`;
  if (!cur || cur.key !== key) {
    let s = cache.get(key);
    if (!s) { s = build(art, biome, act); cache.set(key, s); if (cache.size > 12) cache.delete(cache.keys().next().value); }
    const cv = document.createElement('canvas'); cv.width = W; cv.height = CH; cv.className = 'ev-scene';
    const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = false;
    cur = { key, cv, ctx, s };
  }
  el.prepend(cur.cv);
  if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
}
