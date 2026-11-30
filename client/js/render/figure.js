// Figure umanoidi disegnate a pixel per ogni posa, senza ruotare immagini.
// Testa, busto, veste, mantello, faretra e ali sono pezzi già disegnati che vengono solo spostati;
// braccia, gambe e armi sono forme ricalcolate a ogni posa (capsule ombreggiate, lame, archi),
// quindi restano nitide a qualunque angolo. Ogni elemento ha il suo contorno scuro e i livelli
// seguono un ordine fisso (dietro → busto → testa → arma → braccio davanti → mano sull'impugnatura),
// così armi e oggetti non si compenetrano con il corpo.
import { shade, sleeveColor } from './rigparts.js';

const PROC = new Set(['legF', 'legB', 'armU', 'armL', 'armB', 'weapon']);
const EL_GLOW = { fuoco: '#ff7a2f', gelo: '#7fd4ff', fulmine: '#ffe45c', luce: '#fff2b0', ombra: '#a77bff' };

// rotazione del pezzo come in drawRig2D: angolo 0 = verso il basso, negativo = in avanti (sinistra)
const rot = ([x, y], a) => [x * Math.cos(a) + y * Math.sin(a), -x * Math.sin(a) + y * Math.cos(a)];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const dirOf = (a) => [Math.sin(a), Math.cos(a)];
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

// ---------- primitive a pixel ----------
// capsula ombreggiata tra due punti: luce sul lato in alto a sinistra, ombra fredda su quello opposto
function capsule(x, a, b, w, col, { light = true } = {}) {
  const [ax, ay] = a, [bx, by] = b;
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, L = Math.sqrt(L2);
  let nx = dy / L, ny = -dx / L;
  if (nx + ny < 0) { nx = -nx; ny = -ny; } // normale verso il basso a destra (lato in ombra)
  const r = w / 2;
  const base = col, dark = shade(col, -0.28), lite = shade(col, 0.2);
  const x0 = Math.floor(Math.min(ax, bx) - r - 1), x1 = Math.ceil(Math.max(ax, bx) + r + 1);
  const y0 = Math.floor(Math.min(ay, by) - r - 1), y1 = Math.ceil(Math.max(ay, by) + r + 1);
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
    const cx = px + 0.5, cy = py + 0.5;
    const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / L2));
    const qx = ax + dx * t, qy = ay + dy * t;
    const ex = cx - qx, ey = cy - qy;
    if (ex * ex + ey * ey > r * r) continue;
    const s = ex * nx + ey * ny;
    x.fillStyle = s > r - 1.1 ? dark : light && w >= 3 && s < -(r - 1) ? lite : base;
    x.fillRect(px, py, 1, 1);
  }
}
function disc(x, c, r, col, hi = true) {
  const [cx, cy] = c;
  for (let py = Math.floor(cy - r); py <= Math.ceil(cy + r); py++) for (let px = Math.floor(cx - r); px <= Math.ceil(cx + r); px++) {
    const ex = px + 0.5 - cx, ey = py + 0.5 - cy;
    if (ex * ex + ey * ey > r * r) continue;
    x.fillStyle = hi && ex + ey < -r * 0.5 ? shade(col, 0.3) : ex + ey > r * 0.6 ? shade(col, -0.25) : col;
    x.fillRect(px, py, 1, 1);
  }
}
function pix(x, p, col, w = 1, h = 1) { x.fillStyle = col; x.fillRect(Math.round(p[0]), Math.round(p[1]), w, h); }
function polyFill(x, col, pts) {
  x.fillStyle = col;
  const ys = pts.map((q) => q[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    const xs = [];
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
      if ((y + 0.5 >= y0 && y + 0.5 < y1) || (y + 0.5 >= y1 && y + 0.5 < y0)) xs.push(x0 + ((y + 0.5 - y0) * (x1 - x0)) / (y1 - y0));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) { const a = Math.round(xs[k]), b = Math.round(xs[k + 1]); if (b > a) x.fillRect(a, y, b - a, 1); }
  }
}
// contorno di un livello: i pixel vuoti accanto a quelli pieni prendono una versione scura e fredda del vicino
function outline(c) {
  const w = c.width, h = c.height, x = c.getContext('2d');
  const img = x.getImageData(0, 0, w, h), d = img.data, out = new Uint8ClampedArray(d);
  const A = (X, Y) => (X < 0 || Y < 0 || X >= w || Y >= h ? 0 : d[(Y * w + X) * 4 + 3]);
  for (let y = 0; y < h; y++) for (let X = 0; X < w; X++) {
    const i = (y * w + X) * 4;
    if (d[i + 3] >= 128) continue;
    const nb = [[X, y + 1], [X + 1, y], [X - 1, y], [X, y - 1]].find(([a, b]) => A(a, b) >= 128);
    if (!nb) continue;
    const j = (nb[1] * w + nb[0]) * 4;
    out[i] = d[j] * 0.32; out[i + 1] = d[j + 1] * 0.3; out[i + 2] = Math.min(255, d[j + 2] * 0.42 + 14); out[i + 3] = 255;
  }
  img.data.set(out); x.putImageData(img, 0, 0);
}

// ---------- armi ----------
function tierLook(s) {
  const t = Math.max(1, Math.min(4, s.wtier || (s.key?.startsWith('enemy') ? 2 : 1))); // i nemici impugnano acciaio
  const el = EL_GLOW[s.wel];
  return {
    t,
    steel: ['#a6a29c', '#c8ccd4', '#b4c4e4', '#f4ecd0'][t - 1], edge: ['#d4d0ca', '#f4f6fa', '#e8f0ff', '#ffffff'][t - 1],
    guard: ['#6a6e78', '#c9a24a', '#d8dce8', '#ffd85a'][t - 1], gem: el || ['#6a4a3a', '#8a1e2b', '#3a7ad8', '#ffe45c'][t - 1],
    wood: ['#7a5a3a', '#8a6a42', '#4a3a5a', '#e8d8b0'][t - 1], orb: el || ['#8fe3ff', '#9fe8ff', '#ff9aff', '#ffe45c'][t - 1],
  };
}
// lama dritta: impugnatura, guardia perpendicolare, lama con filo chiaro e punta
function blade(x, hand, u, T, { len, w, guard, ws }) {
  const v = [-u[1], u[0]];
  const at = (k, j = 0) => [hand[0] + u[0] * k + v[0] * j, hand[1] + u[1] * k + v[1] * j];
  capsule(x, at(-3 * ws), at(1 * ws), 2 * ws, '#4a3424', { light: false });
  disc(x, at(-3.5 * ws), 1.2 * ws, T.guard);
  capsule(x, at(2 * ws, -guard * ws), at(2 * ws, guard * ws), 2 * ws, T.guard);
  if (T.t >= 2) pix(x, at(2 * ws), T.gem);
  capsule(x, at(3 * ws), at((3 + len - 2) * ws), w * ws, T.steel);
  capsule(x, at((3 + len - 2) * ws), at((3 + len) * ws), Math.max(1, (w - 1) * ws), T.steel);
  // filo della lama sul lato in luce
  const lx = v[0] + v[1] < 0 ? 1 : -1;
  capsule(x, at(4 * ws, lx * (w * ws / 2 - 0.6)), at((2 + len - 2) * ws, lx * (w * ws / 2 - 0.6)), 1, T.edge, { light: false });
  if (T.t >= 3) capsule(x, at(5 * ws), at((len - 1) * ws), 1, T.gem, { light: false });
}
function drawWeapon(x, def, P) {
  const s = def.spec, T = tierLook(s), ws = def.chibi ? 1 : 1.5;
  const u = dirOf(P.aW), hand = P.handF;
  const at = (k) => [hand[0] + u[0] * k * ws, hand[1] + u[1] * k * ws];
  switch (def.weapon) {
    case 'pugnale': blade(x, hand, u, T, { len: 6 + T.t, w: 2, guard: 2, ws }); break;
    case 'spadone': blade(x, hand, u, T, { len: 20, w: 4, guard: 4, ws }); break;
    case 'mazza': {
      capsule(x, at(-2), at(10), 2 * ws, T.wood);
      if (T.t >= 2) capsule(x, at(8), at(8.5), 3 * ws, T.guard);
      const h = at(12.5);
      disc(x, h, 3.2 * ws, shade(T.steel, -0.1));
      const v = [-u[1], u[0]];
      for (const [a, b] of [[0, 4.2], [0, -4.2], [4.2, 0]]) pix(x, [h[0] + u[0] * a * ws + v[0] * b * ws, h[1] + u[1] * a * ws + v[1] * b * ws], shade(T.steel, -0.4));
      break;
    }
    case 'bastone': {
      capsule(x, at(-5), at(17), 2 * ws, T.wood);
      const v = [-u[1], u[0]], tip = at(18.5);
      for (const j of [-2, 2]) capsule(x, at(15.5), [tip[0] + v[0] * j * ws, tip[1] + v[1] * j * ws], 1, T.guard, { light: false });
      disc(x, at(19.5), 2.6 * ws, T.orb);
      pix(x, add(at(19.5), [-1, -1]), '#ffffff');
      break;
    }
    case 'lanterna': { // pende sempre dritta dalla mano
      const top = add(hand, [0, 2 * ws]);
      capsule(x, hand, top, 1, '#3a3036', { light: false });
      const W = Math.round(7 * ws), H = Math.round(8 * ws), lx = Math.round(top[0] - W / 2), ly = Math.round(top[1]);
      x.fillStyle = T.guard; x.fillRect(lx, ly, W, 2);
      x.fillStyle = shade(T.guard, -0.3); x.fillRect(lx, ly + 2, W, H - 3);
      const g = s.glow || '#fff2b0';
      x.fillStyle = g; x.fillRect(lx + 1, ly + 3, W - 2, H - 5);
      x.fillStyle = shade(g, 0.5); x.fillRect(lx + 2, ly + 4, Math.max(1, W - 5), Math.max(1, H - 7));
      x.fillStyle = shade(T.guard, -0.45); x.fillRect(lx + Math.floor(W / 2), ly + 3, 1, H - 5);
      x.fillStyle = T.guard; x.fillRect(lx, ly + H - 1, W, 2);
      break;
    }
    case 'liuto': { // tenuto davanti al busto, il manico verso l'alto in avanti
      const c = add(P.hip, rot([-2 * ws, -5 * ws], P.aT));
      const body = T.t >= 3 ? '#7a3a5a' : '#a0682f';
      const n0 = add(c, [-5 * ws, -5 * ws]), n1 = add(c, [-12 * ws, -12 * ws]);
      capsule(x, n0, n1, 2 * ws, '#3a2410');
      for (const k of [0.35, 0.65]) pix(x, add(n0, [(n1[0] - n0[0]) * k, (n1[1] - n0[1]) * k]), T.guard);
      capsule(x, n1, add(n1, [1 * ws, -2.5 * ws]), 2 * ws, '#e8d8b0'); // cassetta dei piroli piegata all'indietro
      disc(x, add(c, [-2.6 * ws, -2.6 * ws]), 3.4 * ws, body); // lobo superiore
      disc(x, c, 4.8 * ws, body); // cassa
      disc(x, add(c, [-1.6 * ws, -1.6 * ws]), 1.4 * ws, '#1a0e08', false); // rosa
      capsule(x, add(c, [2.5 * ws, 2.5 * ws]), n1, 1, '#f0e8d0', { light: false }); // corde
      x.fillStyle = shade(body, -0.4); x.fillRect(Math.round(c[0] + 1.5 * ws), Math.round(c[1] + 1.5 * ws), 2, 1); // ponticello
      if (T.t >= 2) pix(x, add(c, [3.5 * ws, 0]), T.guard);
      break;
    }
    case 'arco': {
      // l'arco segue l'asse dell'arma; il ventre sporge verso il bersaglio, la corda torna alla mano dietro se tesa
      const a = u; let n = [-a[1], a[0]]; if (n[0] > 0) n = [-n[0], -n[1]];
      const R = 11 * ws, B = 3.5 * ws;
      const pt = (t) => [hand[0] + a[0] * R * t + n[0] * B * (1 - t * t) - n[0] * B, hand[1] + a[1] * R * t + n[1] * B * (1 - t * t) - n[1] * B];
      // centro dell'arco sulla mano
      const off = [n[0] * B, n[1] * B];
      const q = (t) => add(pt(t), off);
      let prev = q(-1);
      for (let i = 1; i <= 12; i++) { const cur = q(-1 + (i * 2) / 12); capsule(x, prev, cur, 2 * ws, T.wood); prev = cur; }
      const t1 = q(-1), t2 = q(1);
      if (P.tense) {
        const b = P.handB;
        capsule(x, t1, b, 1, '#e8e0c8', { light: false }); capsule(x, t2, b, 1, '#e8e0c8', { light: false });
        const tip = add(hand, [n[0] * 5 * ws, n[1] * 5 * ws]);
        capsule(x, b, tip, 1, T.steel, { light: false });
        polyFill(x, '#c94a3a', [add(b, [n[0] * -1, n[1] * -1 - 1]), add(b, [-n[0] * 3, -n[1] * 3]), add(b, [n[0] * -1, n[1] * -1 + 1])]);
        pix(x, tip, T.edge);
      } else capsule(x, t1, t2, 1, '#e8e0c8', { light: false });
      if (T.t >= 3) { pix(x, t1, T.gem); pix(x, t2, T.gem); }
      break;
    }
    default: blade(x, hand, u, T, { len: 12 + T.t, w: 3, guard: 3, ws });
  }
}

// ---------- braccia, gambe ----------
function limbColors(s) {
  const sleeve = sleeveColor(s);
  const glove = s.outfit === 'ranger' || s.outfit === 'hood' ? '#5a3a22' : s.outfit === 'plate' ? shade(sleeve, 0.1) : sleeve;
  const pants = s.outfit === 'plate' ? (s.steel || '#6a6e78') : s.outfit === 'hood' ? '#2a2630' : shade(s.cloth, -0.45);
  const boot = s.outfit === 'plate' ? '#5a5e6a' : '#4a3226';
  const hand = s.tf?.includes('glassArm') ? '#e8ffff' : s.skin;
  return { sleeve, glove, pants, boot, hand };
}
function drawLeg(x, def, hip, a, len, w, back) {
  const C = limbColors(def.spec), k = back ? -0.22 : 0;
  const thigh = len * 0.4, shin = len * 0.36;
  const bend = Math.max(0, -a) * 0.7 + (a > 0.2 ? 0.25 : 0); // il ginocchio si piega quando la gamba va avanti o indietro
  const knee = add(hip, [Math.sin(a) * thigh, Math.cos(a) * thigh]);
  const as = a + bend * (a < 0 ? 1 : -0.4);
  const ankle = add(knee, [Math.sin(as) * shin, Math.cos(as) * shin]);
  capsule(x, hip, knee, w, shade(C.pants, k));
  capsule(x, knee, ankle, w - 1, shade(C.pants, k - 0.06));
  if (def.spec.outfit === 'plate') pix(x, add(knee, [-1, -1]), shade('#d8dce4', k), 2, 2);
  // stivale rivolto in avanti, suola orizzontale
  const bh = Math.max(3, Math.round(len * 0.17)), bw = Math.round(w + 2);
  const fx = Math.round(ankle[0]), fy = Math.round(ankle[1]);
  const b = shade(C.boot, k);
  polyFill(x, b, [[fx - Math.ceil(w / 2), fy - 1], [fx + Math.ceil(w / 2), fy - 1], [fx + Math.ceil(w / 2), fy + bh], [fx - bw, fy + bh], [fx - bw, fy + bh - 2]]);
  x.fillStyle = shade(b, 0.25); x.fillRect(fx - Math.ceil(w / 2), fy - 1, Math.ceil(w / 2) * 2, 1);
  x.fillStyle = shade(b, -0.35); x.fillRect(fx - bw, fy + bh - 1, bw + Math.ceil(w / 2), 1);
}
function drawArm(x, def, P, which) {
  const C = limbColors(def.spec);
  if (which === 'back') {
    const col = shade(C.sleeve, -0.28);
    capsule(x, P.shB, P.elB, P.armW, col);
    capsule(x, P.elB, P.handB, P.armW - 1, shade(C.glove === C.sleeve ? col : C.glove, C.glove === C.sleeve ? 0 : -0.25));
    disc(x, P.handB, P.handR, shade(C.hand, -0.25), false);
    return;
  }
  if (which === 'upper') {
    capsule(x, P.shF, P.elF, P.armW, C.sleeve);
    if (def.spec.outfit === 'plate') disc(x, add(P.shF, [0, 0.5]), P.armW * 0.62, shade(C.sleeve, 0.12));
    return;
  }
  capsule(x, P.elF, P.wristF, P.armW - 1, C.glove);
}

// ---------- posa → articolazioni ----------
function joints(def, pose, fx, fy) {
  const byName = Object.fromEntries(def.parts.map((p) => [p.name, p]));
  const hipY = byName.hips.at[1];
  const hip = [fx + (pose.dx || 0), fy - hipY - (pose.dy || 0)];
  const aT = (pose.hips || 0) + (pose.torso || 0);
  const local = (name) => { const p = byName[name]; return [p.at[0], -p.at[1]]; };
  const shF = add(hip, rot(local('armU'), aT)), shB = add(hip, rot(local('armB'), aT));
  const lenU = Math.hypot(...byName.armL.at), lenL = Math.hypot(...byName.weapon.at);
  const aU = aT + (pose.armU || 0), aL = aU + (pose.armL || 0), aW = aL + (pose.weapon || 0);
  const elF = add(shF, dirOf(aU).map((v) => v * lenU));
  const handF = add(elF, dirOf(aL).map((v) => v * lenL));
  const wristF = add(elF, dirOf(aL).map((v) => v * (lenL - 2)));
  const armBp = byName.armB, lenB = armBp.h - armBp.pivot[1] - 2;
  const aB = aT + (pose.armB || 0);
  const elB = add(shB, dirOf(aB).map((v) => v * lenB * 0.5));
  const handB = add(shB, dirOf(aB).map((v) => v * lenB));
  const legP = byName.legF;
  return {
    hip, aT, shF, shB, elF, handF, wristF, elB, handB, aW, tense: !!pose.tense,
    armW: Math.max(3, Math.round(byName.armU.w * 0.62)), handR: def.chibi ? 1.6 : 2,
    legLen: legP.h - legP.pivot[1], legW: Math.max(4, Math.round(legP.w * 0.62)),
    legAt: { legF: local('legF'), legB: local('legB') },
  };
}
// posizione di un pezzo disegnato: segue l'articolazione del genitore ma non ruota
function anchorOf(def, pose, P, name, cache) {
  if (cache[name]) return cache[name];
  const p = def.parts.find((q) => q.name === name);
  if (!p.parent) return (cache[name] = { pos: P.hip, ang: pose.hips || 0 });
  const par = anchorOf(def, pose, P, p.parent, cache);
  const pos = add(par.pos, rot([p.at[0], -p.at[1]], par.ang));
  return (cache[name] = { pos, ang: par.ang + (name === 'torso' ? pose.torso || 0 : 0) });
}

// Disegna la figura sulla tela: (fx, fy) è il punto tra i piedi, scale ingrandisce a pixel netti
const layer = document.createElement('canvas');
const work = document.createElement('canvas');
export function drawFigure(ctx, def, pose, scale, fx, fy) {
  const TW = 128, TH = Math.ceil(def.height + 64), FX = 64, FY = TH - 14;
  for (const c of [layer, work]) { if (c.width !== TW || c.height !== TH) { c.width = TW; c.height = TH; } }
  const wx = work.getContext('2d'), lx = layer.getContext('2d', { willReadFrequently: true });
  wx.clearRect(0, 0, TW, TH);
  const P = joints(def, pose, FX, FY);
  const cache = {};
  const proc = (fn) => { lx.clearRect(0, 0, TW, TH); fn(lx); outline(layer); wx.drawImage(layer, 0, 0); };
  // mano sopra e dietro la testa (carica di un fendente): braccio e arma passano dietro la testa
  const neck = anchorOf(def, pose, P, 'head', cache).pos;
  const behind = P.handF[1] < neck[1] + 1 && P.handF[0] > P.shF[0] - 1;
  const zOf = (p) => (behind && ['armU', 'armL', 'weapon'].includes(p.name) ? p.z - 1.5 : p.z);
  const list = [...def.parts].filter((p) => p.canvas || PROC.has(p.name)).sort((a, b) => zOf(a) - zOf(b));
  for (const p of list) {
    switch (p.name) {
      case 'legF': case 'legB': proc((x) => drawLeg(x, def, add(P.hip, P.legAt[p.name]), (pose.hips || 0) + (pose[p.name] || 0), P.legLen, P.legW, p.name === 'legB')); break;
      case 'armB': proc((x) => drawArm(x, def, P, 'back')); break;
      case 'armU': proc((x) => drawArm(x, def, P, 'upper')); break;
      case 'armL': proc((x) => { drawArm(x, def, P, 'lower'); disc(x, P.handF, P.handR, limbColors(def.spec).hand); }); break; // la mano chiude l'impugnatura
      case 'weapon': proc((x) => drawWeapon(x, def, P)); break;
      default: {
        const a = anchorOf(def, pose, P, p.name, cache);
        let img = p.canvas;
        wx.drawImage(img, Math.round(a.pos[0] - p.pivot[0]), Math.round(a.pos[1] - p.pivot[1]));
      }
    }
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(work, 0, 0, TW, TH, Math.round(fx - FX * scale), Math.round(fy - FY * scale), TW * scale, TH * scale);
}
