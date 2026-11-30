// Battaglia laterale 2D in stile JRPG 16-bit: tela a bassa risoluzione ingrandita a pixel interi,
// fondale dipinto con retinatura, sprite a fotogrammi, effetti a pixel e transizione a mosaico.
import { THREE } from './engine.js';
import { heroDef, enemyDef, poseFor, drawRig2D, ANIM_DUR, attackKeys } from './rig.js';
import { renderHero, heroPoses, HERO_KEYS, frameFor } from './pix3d.js';
import { ENEMIES } from '/shared/data/enemies.js';
import { ELEMENTS, STATUSES } from '/shared/rules.js';
import { buildBackdrop, drawBackdropAnim } from './battlebg.js';

const ELCOL = { fuoco: '#ff7a2f', gelo: '#7fd4ff', fulmine: '#ffe45c', luce: '#fff2b0', ombra: '#a77bff', taglio: '#ffffff', punta: '#ffffff', botta: '#e8d8b8' };
const ELFX = { fuoco: 'fire', gelo: 'ice', fulmine: 'thunder', luce: 'light', ombra: 'shadow', taglio: 'slash', punta: 'pierce', botta: 'blunt' };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16);
const STEP = 18; // passo in avanti di chi agisce, in pixel
const TAU = Math.PI * 2;

const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const toHex = (c) => (c.startsWith('#') ? c : '#' + c.match(/\d+/g).slice(0, 3).map((v) => (+v).toString(16).padStart(2, '0')).join(''));

// ---------- fotogrammi disegnati dalle marionette ----------
// Ogni animazione viene «cotta» in pochi fotogrammi netti, alla risoluzione nativa dei pixel:
// niente rotazioni continue, solo pose chiave come negli sprite 16-bit.
const BAKED = new WeakMap();
function frameSpecs(def, anim) {
  const fam = def.family;
  const D = ANIM_DUR[anim] || 1;
  const timed = (ks) => ks.map((k) => [k * D, 0, D]);
  if (fam === 'humanoid') {
    switch (anim) {
      case 'walk': return { f: [0, 1, 2, 3].map((i) => [0, (i * Math.PI) / 18, 1]), rate: 0.11 };
      case 'attack': return { f: timed(attackKeys(def)), keys: attackKeys(def) };
      case 'cast': return { f: [[0.35 * D, 0, D], [0.75 * D, 0.5, D]], rate: 0.12 };
      case 'hurt': return { f: timed([0.25]) };
      case 'guard': return { f: [[0, 0, 1]] };
      case 'ko': return { f: [[0, 0, 1]] };
      case 'cheer': return { f: [[0, 0, 1], [0, Math.PI / 12, 1]], rate: 0.16 };
      default: return { f: [[0, 0, 1], [0, 0.72, 1]], rate: 0.5 };
    }
  }
  if (anim === 'attack') return { f: timed(attackKeys(def)), keys: attackKeys(def) };
  if (anim === 'hurt') return { f: timed([0.3]) };
  if (anim === 'cast' && fam !== 'slime') return { f: [[0.4 * D, 0, D], [0.75 * D, 0.3, D]], rate: 0.14 };
  if (fam === 'flyer') { const per = TAU / (def.ghost ? 1.6 : 7); return { f: [0, 1, 2, 3].map((i) => [0, (i * per) / 4, 1]), rate: def.ghost ? 0.22 : 0.07 }; }
  if (fam === 'beast' && anim === 'walk') return { f: [0, 1, 2, 3].map((i) => [0, (i * Math.PI) / 24, 1]), rate: 0.1 };
  return { f: [[0, 0, 1], [0, 0.65, 1]], rate: 0.45 };
}
// Riduzione «a maggioranza»: la posa viene disegnata a K× e ogni blocco K×K diventa il colore più
// frequente. Le parti ruotate restano linee pulite (come RotSprite) e quelle dritte non cambiano.
const K = 4;
function majorityDown(big, W, H) {
  const bd = big.getContext('2d').getImageData(0, 0, W * K, H * K).data;
  const out = new ImageData(W, H), od = out.data;
  const counts = new Map();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    counts.clear();
    let n = 0, best = 0, bestKey = 0;
    for (let dy = 0; dy < K; dy++) {
      let i = ((y * K + dy) * W * K + x * K) * 4;
      for (let dx = 0; dx < K; dx++, i += 4) {
        if (bd[i + 3] < 128) continue;
        n++;
        const key = (bd[i] << 16) | (bd[i + 1] << 8) | bd[i + 2];
        const c = (counts.get(key) || 0) + 1;
        counts.set(key, c);
        if (c > best) { best = c; bestKey = key; }
      }
    }
    if (n < 6) continue; // meno di ~3/8 del blocco: resta trasparente
    const o = (y * W + x) * 4;
    od[o] = bestKey >> 16; od[o + 1] = (bestKey >> 8) & 255; od[o + 2] = bestKey & 255; od[o + 3] = 255;
  }
  return out;
}
// mult: ingrandimento extra (i nemici sono più grandi degli eroi, come nei JRPG 16-bit)
// vista di battaglia degli eroi: di tre quarti, rivolti a sinistra, camera appena rialzata
export const HERO_FACING = Math.PI / 3, HERO_PITCH = 0.32, ENEMY_K = 1.45;
const HERO_RATE = { walk: 0.12, cast: 0.12, cheer: 0.16 };
export function bake(def, anim, mult = 1) {
  let m = BAKED.get(def);
  if (!m) { m = new Map(); BAKED.set(def, m); }
  const key = anim + '@' + mult;
  if (m.has(key)) return m.get(key);
  if (def.pix) { // eroi e nemici umanoidi: modello 3D fotografato in pixel art
    // i nemici sono più grandi, con la testa meno sproporzionata, e guardano a destra verso gli eroi
    const k = def.enemy ? ENEMY_K * (def.size || 1) : 1, opts = def.enemy ? { k, headK: 0.74 } : {};
    const facing = def.enemy ? -HERO_FACING : HERO_FACING;
    const fr = frameFor(k);
    const frames = heroPoses(def.pix, anim).map((p) => renderHero(def.pix, p, facing, HERO_PITCH, opts));
    const ks = anim === 'attack' ? HERO_KEYS.attack[def.pix.weapon] || HERO_KEYS.attack.default : anim === 'hurt' ? HERO_KEYS.hurt : null;
    const set = { frames, fx: fr.fx, fy: fr.fy, keys: ks && ks.length === frames.length ? ks : null, rate: HERO_RATE[anim] || 0.5, noMirror: true };
    m.set(key, set);
    return set;
  }
  const sc = (def.size || 1) * mult;
  const W = Math.ceil(120 * sc), H = Math.ceil((def.height + 46) * sc);
  const fx = Math.round(W / 2), fy = H - Math.ceil(14 * sc);
  const spec = frameSpecs(def, anim);
  const big = document.createElement('canvas'); big.width = W * K; big.height = H * K;
  const bx = big.getContext('2d', { willReadFrequently: true });
  const frames = spec.f.map(([t, time, dur]) => {
    bx.clearRect(0, 0, big.width, big.height);
    drawRig2D(bx, def, poseFor(def, anim, t, time, dur), sc * K, fx * K, fy * K);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    c.getContext('2d').putImageData(majorityDown(big, W, H), 0, 0);
    return c;
  });
  const set = { frames, fx, fy, keys: spec.keys || null, rate: spec.rate || 0.5 };
  m.set(key, set);
  return set;
}
// riquadro approssimativo per clic, etichette e ombre
function boxOf(def, mult = 1) {
  if (def.pix) { const k = def.enemy ? ENEMY_K * (def.size || 1) : 1; return { w: 18 * k, h: 36 * k }; }
  const sc = (def.size || 1) * mult;
  const w = { humanoid: 30, beast: 52, flyer: 44, slime: 32 }[def.family] || 36;
  return { w: w * sc, h: def.height * sc };
}

// ---------- cursore a mano ----------
// la classica manina col dito teso: disegnata in verticale, poi ruotata così che il dito punti il bersaglio a destra
function handCursor() {
  const rows = [
    '....KK..........',
    '...KWWK.........',
    '...KWWK.........',
    '...KWWK.........',
    '...KWWKKK.......',
    '...KWWKWWKKK....',
    '...KWWKWWKWWKK..',
    '...KWWKWWKWWKWK.',
    'KK.KWWKWWKWWKWK.',
    'KWKKWWWWWWWWWWK.',
    'KWWKWWWWWWWWWGK.',
    '.KWWWWWWWWWWWGK.',
    '.KWWWWWWWWWWWGK.',
    '..KWWWWWWWWWWGK.',
    '..KWWWWWWWWWGK..',
    '...KWWWWWWWWGK..',
    '...KWWWWWWWWGK..',
    '...KKKKKKKKKKK..',
  ];
  const w = rows[0].length, h = rows.length;
  const up = document.createElement('canvas'); up.width = w; up.height = h;
  const x = up.getContext('2d');
  const col = { K: '#10101c', W: '#ffffff', G: '#b8b8d0' };
  rows.forEach((r, y) => [...r].forEach((ch, X) => { if (col[ch]) { x.fillStyle = col[ch]; x.fillRect(X, y, 1, 1); } }));
  const c = document.createElement('canvas'); c.width = h; c.height = w;
  const r = c.getContext('2d'); r.imageSmoothingEnabled = false;
  r.translate(h, 0); r.rotate(Math.PI / 2); r.drawImage(up, 0, 0);
  return c;
}

export class BattleView {
  constructor(engine, overlay) {
    this.engine = engine;
    this.overlay = overlay;
    // la tela 3D resta ferma: la battaglia è disegnata su una tela 2D sovrapposta
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.5, 10);
    this.noRender = true;
    this.cv = document.createElement('canvas');
    this.cv.id = 'battle2d';
    this.cv.style.display = 'none';
    document.getElementById('gl').after(this.cv);
    this.ctx = this.cv.getContext('2d');
    this.small = document.createElement('canvas');
    this.scratch = document.createElement('canvas');
    this.sctx = this.scratch.getContext('2d', { willReadFrequently: true });
    this.hand = handCursor();
    this.units = new Map();
    this.fx = []; this.parts = []; this.projs = [];
    this.lastSeq = -1; this.combatKey = null;
    this.targets = new Set();
    this.onUnitClick = null;
    this.flashA = 0; this.flashCol = '#ffffff'; this.shakeT = 0; this.mosaicT = 0; this.hitStop = 0;
    this.resetFx();
    this._active = false;
    this.cv.addEventListener('click', (e) => { const id = this.pickUnit(e.clientX, e.clientY); if (id) this.onUnitClick?.(id); });
    this.cv.addEventListener('pointermove', (e) => { this.hoverId = this.pickUnit(e.clientX, e.clientY); this.cv.style.cursor = this.hoverId && this.targets.has(this.hoverId) ? 'pointer' : ''; });
    this.onResize();
  }
  get active() { return this._active; }
  set active(v) {
    this._active = v;
    this.cv.style.display = v ? '' : 'none';
    if (!v) for (const e of this.units.values()) e.label.style.display = 'none';
  }

  // scala intera: ogni pixel della scena è un quadrato di S×S pixel dello schermo
  onResize() {
    const S = Math.max(1, Math.round(innerHeight / 380));
    this.S = S;
    this.W = Math.ceil(innerWidth / S); this.H = Math.ceil(innerHeight / S);
    this.cv.width = this.W; this.cv.height = this.H;
    this.cv.style.width = this.W * S + 'px'; this.cv.style.height = this.H * S + 'px';
    this.ctx.imageSmoothingEnabled = false;
    if (this.state?.combat) { this.buildBg(this.envBg, this.state.act); this.layout(); for (const e of this.units.values()) { e.x = e.home.x; e.y = e.home.y; } }
  }

  // ---------- fondale ----------
  buildBg(biome, act) {
    this.envBg = biome;
    // fondale dettagliato e strati animati (sole spezzato, nuvole, nebbia): vedi battlebg.js
    this.scene = buildBackdrop(this.W, this.H, biome, act);
    this.bg = this.scene.bg;
    this.horizon = this.scene.horizon;
    this.embers = this.scene.embers;
    this.emberCol = this.scene.emberCol;
  }

  // ---------- disposizione ----------
  layout() {
    const W = this.W, H = this.H;
    const groups = new Map();
    for (const e of this.units.values()) {
      const k = e.u.side + (e.u.boss ? 'B' : e.u.row);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(e);
    }
    // fascia libera tra la barra dei turni (e il diario) in alto e la finestra dei comandi in basso,
    // misurata sullo schermo: nessuna unità né etichetta finisce sotto l'interfaccia
    const S = this.S, vh = innerHeight;
    const tb = document.querySelector('#combatui .turnbar');
    let topPx = tb ? tb.getBoundingClientRect().bottom : vh * 0.14;
    topPx = Math.max(topPx, (vh <= 820 ? 100 : 118) + 40); // finestra col nome della tecnica
    const lp = document.getElementById('logpanel');
    if (lp && lp.offsetParent) topPx = Math.max(topPx, Math.min(lp.getBoundingClientRect().bottom, vh * 0.32));
    const cmd = document.querySelector('#combatui .cmd:not(.waiting)');
    if (cmd) this.cmdH = Math.max(this.cmdH || 0, cmd.offsetHeight);
    const partyTop = document.getElementById('party')?.getBoundingClientRect().top || vh * 0.86;
    const botPx = partyTop - 32 - (this.cmdH || vh * 0.26);
    const topI = Math.round(topPx / S) + 20, botI = Math.max(topI + 10, Math.round(botPx / S) - 4); // 20 px per le etichette
    // griglia: per schieramento 2 file (fronte, retro) × 3 corsie; le corsie più lontane stanno più in alto
    // e la griglia è inclinata come vista da dietro le spalle degli eroi (prospettiva della vecchia scena 3D)
    const alive = [...this.units.values()].filter((e) => !this.gone(e));
    const tallest = Math.max(38, ...alive.filter((e) => !e.isHero && !e.u.boss).map((e) => e.box.h));
    let feet0 = Math.round(topI + tallest * 0.85);
    let ch = (botI - feet0) / 2.5;
    if (ch < 12) { ch = 12; feet0 = botI - 30; }
    if (ch > 34) { // spazio in abbondanza (schermi grandi): griglia centrata in verticale, non schiacciata in alto
      const lo = feet0, hi = botI - 34 * 0.5;
      ch = 34; feet0 = Math.round((lo + hi) / 2 - ch);
    }
    // inclinazione: più le corsie sono strette, più ognuna si sposta di lato, così chi sta dietro resta visibile
    const widest = Math.max(18, ...alive.filter((e) => !e.u.boss).map((e) => e.box.w));
    const gy0 = feet0 - ch / 2, midY = gy0 + ch * 1.5, sk = Math.max(0.55, Math.min(1.9, (widest * 0.72) / ch));
    // colonne simmetriche rispetto al centro: eroi e nemici si fronteggiano in mezzo allo schermo
    const cols = { hero: [W * 0.63, W * 0.75], enemy: [W * 0.37, W * 0.21] };
    const cw = { hero: Math.max(30, W * 0.1), enemy: Math.max(40, W * 0.15) };
    this.grid = { gy0, ch, midY, sk, cols, cw };
    const occ = new Map();
    for (const e of [...this.units.values()].sort((a, b) => a.order - b.order)) {
      const u = e.u;
      if (u.boss) { // il boss sta sulla prima fila (corsia centrale): la retrovia resta libera e visibile per i rinforzi
        const y = Math.min(botI, Math.round(gy0 + ch * 2.4));
        e.home = { x: Math.round(Math.max(cols.enemy[0], cols.enemy[1] + e.box.w * 0.5 + cw.enemy * 0.5 + 4) + (y - midY) * sk), y };
        continue;
      }
      const lane = Math.max(0, Math.min(2, u.lane | 0)), row = u.row ? 1 : 0;
      const key = u.side + row + lane, k = occ.get(key) || 0; // più unità nella stessa casella: leggermente affiancate
      occ.set(key, k + 1);
      const y = Math.round(gy0 + (lane + 0.5) * ch) - k * 3;
      e.home = { x: Math.round(cols[u.side][row] + (y - midY) * sk + k * 9 * (u.side === 'hero' ? 1 : -1)), y };
    }
  }

  // caselle a terra: parallelogrammi inclinati, la prima fila più marcata, i bersagli validi illuminati
  drawGrid(ctx, t) {
    const G = this.grid;
    if (!G) return;
    const tgtCells = new Set();
    for (const id of this.targets) { const e = this.units.get(id); if (e && !e.u.boss) tgtCells.add(e.u.side + (e.u.row ? 1 : 0) + Math.max(0, Math.min(2, e.u.lane | 0))); }
    const line = (x0, y0, x1, y1) => { const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))); for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + ((x1 - x0) * i) / (n || 1)), Math.round(y0 + ((y1 - y0) * i) / (n || 1)), 1, 1); };
    for (const side of ['hero', 'enemy']) {
      const col = side === 'hero' ? '#ffd27a' : '#ff6a5a';
      for (const row of [0, 1]) {
        for (let lane = 0; lane < 3; lane++) {
          const yt = G.gy0 + lane * G.ch + 1, yb = G.gy0 + (lane + 1) * G.ch - 1;
          const cx = G.cols[side][row], hw = G.cw[side] / 2 - 1;
          const xt = cx + (yt - G.midY) * G.sk, xb = cx + (yb - G.midY) * G.sk;
          const pts = [[xt - hw, yt], [xt + hw, yt], [xb + hw, yb], [xb - hw, yb]];
          const lit = tgtCells.has(side + row + lane);
          // riempimento
          ctx.fillStyle = col;
          ctx.globalAlpha = lit ? 0.22 + Math.sin(t * 6) * 0.1 : row ? 0.05 : 0.11;
          for (let y = Math.ceil(yt); y <= Math.floor(yb); y++) { const k = (y - yt) / (yb - yt || 1), xl = pts[0][0] + (pts[3][0] - pts[0][0]) * k; ctx.fillRect(Math.round(xl), y, Math.round(hw * 2), 1); }
          // bordo
          ctx.globalAlpha = lit ? 1 : row ? 0.45 : 0.85;
          for (let i = 0; i < 4; i++) { const [a, b] = [pts[i], pts[(i + 1) % 4]]; line(a[0], a[1], b[0], b[1]); }
        }
        // FRONTE / RETRO sotto la colonna
        const lbl = this.gridLabel(row ? 'RETRO' : 'FRONTE', row ? '#d8ccb8' : col);
        const yb = G.gy0 + 3 * G.ch + 2, x = G.cols[side][row] + (yb - G.midY) * G.sk;
        ctx.globalAlpha = row ? 0.7 : 1;
        ctx.drawImage(lbl, Math.round(x - lbl.width / 2), Math.round(yb));
      }
    }
    ctx.globalAlpha = 1;
  }
  // scritta a pixel netti (alfa a soglia) con bordo scuro, preparata una volta sola
  gridLabel(text, col) {
    const key = text + col;
    (this._labels ||= new Map());
    if (this._labels.has(key)) return this._labels.get(key);
    const c = document.createElement('canvas'), x = c.getContext('2d');
    x.font = '600 8px "Pixelify Sans", monospace';
    const w = Math.ceil(x.measureText(text).width) + 4;
    c.width = w; c.height = 12;
    x.font = '600 8px "Pixelify Sans", monospace'; x.textBaseline = 'top';
    x.fillStyle = col; x.fillText(text, 2, 1);
    const im = x.getImageData(0, 0, w, 12), d = im.data, out = new Uint8ClampedArray(d.length);
    const [r, g, b] = hexRgb(col);
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 110) { out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = 255; }
    for (let y = 0; y < 12; y++) for (let X = 0; X < w; X++) { const i = (y * w + X) * 4; if (out[i + 3]) continue; if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const xx = X + dx, yy = y + dy; return xx >= 0 && yy >= 0 && xx < w && yy < 12 && d[(yy * w + xx) * 4 + 3] > 110; })) { out[i] = 16; out[i + 1] = 12; out[i + 2] = 24; out[i + 3] = 255; } }
    im.data.set(out); x.putImageData(im, 0, 0);
    if (document.fonts?.check && !document.fonts.check('8px "Pixelify Sans"')) return c; // font non ancora pronto: non memorizzare
    this._labels.set(key, c);
    return c;
  }

  sync(state) {
    const c = state.combat;
    if (!c) return;
    if (c.id !== this.combatKey) this.reset(state, c.id);
    else if (c.bg !== this.envBg) this.buildBg(c.bg, state.act); // il Master ha cambiato il terreno
    let fresh = false;
    for (const u of c.units) {
      let e = this.units.get(u.id);
      if (!e) { e = this.addUnit(u, state); fresh = true; }
      if (e.u.row !== u.row || e.u.lane !== u.lane) fresh = true;
      e.u = u;
      if (!u.alive && !e.dead) { e.dead = true; e.deathT = -1.5; } // la caduta si vede dopo l'impatto
      if (u.alive && e.dead) { e.dead = false; e.deathT = 0; e.hop = 0.5; }
    }
    this.state = state;
    this.layout();
    if (fresh) for (const e of this.units.values()) if (e.entering == null && !e.placed) { e.placed = true; e.x = e.home.x + (e.isHero ? 90 : 0); e.y = e.home.y; e.entering = e.isHero ? 1 : 0; }
    if (c.last && c.last.seq !== this.lastSeq) { this.lastSeq = c.last.seq; this.playAction(c.last); }
    this.activeId = c.active;
  }

  reset(state, key) {
    for (const e of this.units.values()) e.label.remove();
    this.units.clear();
    this.fx = []; this.parts = []; this.projs = [];
    this.resetFx();
    this.combatKey = key;
    this.state = state;
    this.lastSeq = state.combat.last?.seq ?? -1;
    this.buildBg(state.combat.bg, state.act);
    this.mosaicT = 0.75; this.mosaicAt = performance.now(); // ingresso a mosaico, a tempo reale
    this.flash('#ffffff', 0.7);
  }

  addUnit(u, state) {
    const def = u.side === 'hero' ? heroDef(state.heroes.find((x) => x.id === u.heroId)) : enemyDef(u.enemyId);
    // nemici più grandi degli eroi chibi, come nei JRPG 16-bit (i boss sono già grandi di loro)
    const mult = u.side === 'hero' || def.pix ? 1 : Math.min(1.15, 2.4 / (def.size || 1));
    const label = document.createElement('div');
    label.className = 'unit-label px ' + u.side + (u.boss ? ' boss' : '');
    this.overlay.appendChild(label);
    const e = {
      u, def, mult, box: boxOf(def, mult), label, isHero: u.side === 'hero', order: this.units.size,
      x: 0, y: 0, home: { x: 0, y: 0 }, anim: 'idle', animT: Math.random() * 2, timed: false,
      flashT: 0, blinkT: 0, shakeT: 0, stepT: 0, step: 0, hop: 0, dead: !u.alive, deathT: u.alive ? 0 : 1,
    };
    this.units.set(u.id, e);
    return e;
  }

  down(e) { return e.dead && e.deathT > 0; } // caduto, a impatto avvenuto
  gone(e) { return this.down(e) && !e.isHero; }
  play(e, anim) { e.anim = anim; e.animT = 0; e.timed = !!ANIM_DUR[anim]; }

  pickUnit(cx, cy) {
    const px = cx / this.S, py = cy / this.S;
    let best = null;
    for (const [id, e] of this.units) {
      if (this.gone(e)) continue;
      const { w, h } = e.box;
      if (px > e.x - w / 2 - 3 && px < e.x + w / 2 + 3 && py > e.y - h - 2 && py < e.y + 3 && (!best || e.y > best.y)) best = { id, y: e.y };
    }
    return best?.id || null;
  }

  // ---------- effetti ----------
  resetFx() {
    this.lights = [];      // luci di questo fotogramma, registrate dagli effetti e disegnate in somma
    this.dimA = 0; this.dimTo = 0; this.dimHold = 0; // la scena si scurisce durante le magie
    this.impactT = 0;      // fotogrammi d'impatto a silhouette
    this.punch = null;     // zoom della visuale verso il bersaglio
  }
  flash(col = '#ffffff', a = 0.6) { this.flashCol = col; this.flashA = Math.max(this.flashA, a); }
  // luce a bande (sfumatura a gradini, come gli aloni dei giochi 16-bit)
  light(x, y, r, col, a = 0.5) { if (r > 1 && a > 0.01) this.lights.push({ x, y, r, col, a }); }
  dim(a, hold) { this.dimTo = Math.max(this.dimTo, a); this.dimHold = Math.max(this.dimHold, hold); }
  // colpo forte: due fotogrammi a silhouette e zoom verso il bersaglio
  impact(c, big) {
    if (big) { this.impactT = 0.11; this.hitStop = Math.max(this.hitStop, 0.16); }
    this.punch = { x: c.x, y: c.y, amp: big ? 0.1 : 0.035, t: 0, dur: big ? 0.4 : 0.22 };
  }
  center(e) { return { x: e.x, y: e.y - e.box.h * 0.5 }; }
  spark(x, y, col, n = 10, sp = 40, up = 0, life = 0.5, size = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = sp * (0.4 + Math.random() * 0.6);
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, g: 60, life: life * (0.6 + Math.random() * 0.5), max: life, col, s: size });
    }
  }
  addFx(kind, x, y, col, dur, extra = {}) { this.fx.push({ kind, x, y, col, t: 0, dur, dir: 1, seed: Math.random() * 100, ...extra }); }

  popup(unitId, text, cls, delay = 0) {
    setTimeout(() => {
      const e = this.units.get(unitId);
      if (!e || !this._active) return;
      const d = document.createElement('div');
      d.className = 'popup px ' + cls;
      d.textContent = text;
      d.style.left = (e.x + (Math.random() - 0.5) * 10) * this.S + 'px';
      d.style.top = (e.y - e.box.h * 0.55) * this.S + 'px';
      this.overlay.appendChild(d);
      setTimeout(() => d.remove(), 1500);
    }, delay);
  }
  // nome della tecnica in una finestra blu in alto, come nei JRPG 16-bit
  skillName(text, enemy) {
    this.nameBox?.remove();
    const b = document.createElement('div');
    b.className = 'ff-skillname' + (enemy ? ' enemy' : '');
    b.textContent = text;
    this.overlay.appendChild(b);
    this.nameBox = b;
    setTimeout(() => b.remove(), 1300);
  }
  banner(text) {
    const b = document.createElement('div');
    b.className = 'banner px';
    b.textContent = text;
    this.overlay.appendChild(b);
    setTimeout(() => b.remove(), 2000);
  }

  playAction(last) {
    const A = this.units.get(last.actor);
    if (last.skip) { this.popup(last.actor, last.name, 'status'); return; }
    const phys = last.kind === 'phys' && !last.concert && !last.summon;
    const shot = A && last.ranged && !last.summon && !last.concert;
    const col = last.kind === 'heal' ? '#7dff9a' : ELCOL[last.el] || '#ffe8a0';
    let impact = 360;
    if (A) {
      A.stepT = 1.1; // fa un passo avanti per agire, poi torna al suo posto
      if (A.isHero) {
        if (phys) this.play(A, 'attack');
        else if (last.kind || last.charge || last.summon || last.concert) { this.play(A, 'cast'); this.addFx('gather', A.x, A.y - A.box.h * 0.5, col, 0.55); impact = 640; }
      } else {
        A.blinkT = 0.32; // il nemico lampeggia prima di colpire
        const mag = last.kind === 'mag' || last.kind === 'heal' || last.kind === 'buff';
        this.play(A, mag ? 'cast' : 'attack');
        if (mag) { this.addFx('gather', A.x, A.y - A.box.h * 0.5, col, 0.55); impact = 640; } else impact = 430;
      }
      if (!last.summon && last.name) this.skillName(last.name, !A.isHero);
      if (last.summon) { this.flash(ELCOL[last.el] || '#ffffff', 0.85); this.banner(last.name); impact = 900; }
      if (last.concert) { this.flash('#ffe8a0', 0.5); this.banner(last.name); impact = 800; }
      if (last.charge) this.spark(A.x, A.y - A.box.h * 0.4, '#ffd27a', 14 * last.charge, 30, 30, 0.6);
    }
    if (shot) {
      const ids = [...new Set(last.results.filter((r) => r.id !== last.actor && (r.dmg != null || r.miss)).map((r) => r.id))].slice(0, 6);
      ids.forEach((id, k) => {
        const T = this.units.get(id);
        if (!T) return;
        const from = { x: A.x + (A.isHero ? -12 : 12), y: A.y - A.box.h * 0.6 };
        this.projs.push({ from, to: this.center(T), t: -(0.28 + k * 0.09), dur: phys ? 0.22 : 0.34, col: phys && !last.el ? '#f4ecd8' : col, arrow: phys });
      });
      impact = 560;
    }
    // magie, evocazioni e Concerti: la scena si scurisce e restano solo le luci degli incantesimi
    const magic = !phys && ['mag', 'heal', 'buff'].includes(last.kind);
    if (last.summon) this.dim(0.6, 1.8); else if (last.concert) this.dim(0.45, 1.4); else if (magic) this.dim(0.32, (impact + 500) / 1000);
    if (last.aoe === 'row' || last.aoe === 'all') setTimeout(() => { this.shakeT = 0.3; }, impact);
    let i = 0;
    for (const r of last.results) {
      const delay = impact + i * 120; i++;
      const T = this.units.get(r.id);
      setTimeout(() => {
        if (!T) return;
        const c = this.center(T);
        if (r.dmg != null) {
          T.flashT = 0.16; T.shakeT = 0.35;
          T.kbT = 0.22; // spinto indietro di qualche pixel, lontano da chi colpisce
          // critico, Guardia spezzata o colpo di grazia: fotogrammi d'impatto; altrimenti solo un piccolo zoom
          this.impact(c, !!(r.crit || r.broke || T.dead));
          if (!this.down(T)) this.play(T, 'hurt');
          this.hitStop = Math.max(this.hitStop, r.crit || r.broke ? 0.12 : 0.05);
          const el = r.el || last.el || (phys ? 'taglio' : null);
          const kind = ELFX[el] || (phys ? 'slash' : 'blunt');
          this.addFx(kind, c.x, c.y, ELCOL[el] || '#ffffff', kind === 'slash' || kind === 'pierce' || kind === 'blunt' ? 0.3 : 0.6, { dir: T.isHero ? -1 : 1 });
          if (kind === 'thunder') this.flash('#fff8c0', 0.35);
          if (r.crit || r.broke) { this.shakeT = 0.3; this.flash('#ffffff', 0.3); }
        }
        if (r.heal && !r.revived) this.addFx('heal', c.x, T.y, '#7dff9a', 0.8);
        if (r.revived || r.summoned) { this.addFx('light', c.x, T.y, '#fff2b0', 0.7); T.hop = 0.5; }
      }, delay);
      if (r.miss) this.popup(r.id, 'Mancato', 'miss', delay);
      if (r.dmg != null) this.popup(r.id, String(r.dmg), 'dmg' + (r.crit ? ' crit' : '') + (r.weak ? ' weak' : '') + (r.resist ? ' resist' : ''), delay);
      if (r.weak) this.popup(r.id, 'DEBOLE!', 'tag weak', delay + 80);
      if (r.crit) this.popup(r.id, 'CRITICO', 'tag crit', delay + 120);
      if (r.combo) this.popup(r.id, r.combo, 'tag combo', delay + 160);
      if (r.broke) { this.popup(r.id, 'SPEZZATO!', 'tag broke', delay + 100); setTimeout(() => this.flash('#ffe8a0', 0.45), delay); }
      if (r.heal) this.popup(r.id, '+' + r.heal, 'heal', delay);
      if (r.mp) this.popup(r.id, '+' + r.mp + ' PM', 'heal mp', delay);
      if (r.st) this.popup(r.id, STATUSES[r.st]?.name || r.st, 'status', delay + 200);
      if (r.stole) this.popup(r.id, 'Rubato: ' + r.stole, 'status', delay + 200);
      if (r.stealFail) this.popup(r.id, 'Niente da rubare', 'miss', delay + 200);
      if (r.analyzed) this.popup(r.id, 'Debolezze rivelate', 'status', delay);
      if (r.revived) this.popup(r.id, 'Rianimato!', 'heal', delay);
      if (r.cleansed) this.popup(r.id, 'Purificato', 'heal', delay + 100);
      if (r.charge != null) this.popup(r.id, 'Slancio ' + r.charge, 'status', delay);
    }
  }

  setTargets(ids) { this.targets = new Set(ids || []); }

  // ---------- ciclo ----------
  update(dt, t) {
    if (!this._active) return;
    this.hitStop = Math.max(0, this.hitStop - dt);
    const adt = this.hitStop > 0 ? dt * 0.1 : dt;
    const phase = this.state?.combat?.phase;
    for (const e of this.units.values()) this.tickUnit(e, adt, phase);
    this.draw(dt, t);
    this.updateLabels();
  }

  tickUnit(e, dt, phase) {
    const u = e.u;
    e.animT += dt;
    if (e.timed && e.animT >= ANIM_DUR[e.anim]) { e.timed = false; e.anim = 'idle'; e.animT = 0; }
    const disabled = u.broken > 0 || u.statuses?.stun || u.statuses?.sleep || u.statuses?.frozen;
    // entrata in scena: gli eroi arrivano correndo da destra
    const dx = e.home.x - e.x, dy = e.home.y - e.y;
    const walking = Math.abs(dx) > 1 || Math.abs(dy) > 1;
    if (walking) { const v = 140 * dt; const d = Math.hypot(dx, dy); e.x += (dx / d) * Math.min(v, d); e.y += (dy / d) * Math.min(v, d); } else { e.x = e.home.x; e.y = e.home.y; e.entering = null; }
    if (!e.timed) {
      if (e.isHero) e.anim = this.down(e) ? 'ko' : phase === 'victory' ? 'cheer' : walking ? 'walk' : u.defending ? 'guard' : 'idle';
      else e.anim = walking ? 'walk' : 'idle';
    }
    if (disabled && !this.down(e) && !e.timed) e.animT -= dt * 0.85; // stordito: quasi fermo
    // passo avanti: chi agisce e l'eroe di turno escono dalla fila
    e.stepT = Math.max(0, e.stepT - dt);
    const isActive = this.activeId === u.id && phase === 'fight' && e.isHero;
    const want = e.stepT > 0 ? 1 : isActive ? 0.5 : 0;
    e.step += Math.sign(want - e.step) * Math.min(Math.abs(want - e.step), dt * 7);
    e.flashT = Math.max(0, e.flashT - dt);
    e.blinkT = Math.max(0, e.blinkT - dt);
    e.shakeT = Math.max(0, e.shakeT - dt);
    e.kbT = Math.max(0, (e.kbT || 0) - dt);
    e.hop = Math.max(0, e.hop - dt);
    if (e.dead) e.deathT = Math.min(1, e.deathT + dt * 1.4); else e.deathT = 0;
  }

  frameOf(e) {
    const set = bake(e.def, e.anim, e.mult);
    let i = 0;
    if (set.keys) {
      const k = e.animT / (ANIM_DUR[e.anim] || 1);
      while (i < set.keys.length - 1 && k >= set.keys[i + 1] - 0.04) i++;
    } else i = Math.floor(Math.max(0, e.animT) / set.rate) % set.frames.length;
    return { set, img: set.frames[i] };
  }

  // copia dello sprite con tinta e/o dissolvenza dall'alto (morte dei nemici)
  tinted(img, col, a, dissolve = 0) {
    const s = this.scratch, x = this.sctx;
    if (s.width !== img.width || s.height !== img.height) { s.width = img.width; s.height = img.height; }
    x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1;
    x.clearRect(0, 0, s.width, s.height);
    x.drawImage(img, 0, 0);
    if (a > 0) { x.globalCompositeOperation = 'source-atop'; x.globalAlpha = a; x.fillStyle = col; x.fillRect(0, 0, s.width, s.height); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; }
    if (dissolve > 0) {
      const im = x.getImageData(0, 0, s.width, s.height), d = im.data;
      const cut = dissolve * (s.height + 16) - 8;
      for (let Y = 0; Y < s.height; Y++) {
        for (let X = 0; X < s.width; X++) {
          if (Y < cut + BAYER[(Y & 3) * 4 + (X & 3)] * 10 - 5) d[(Y * s.width + X) * 4 + 3] = 0;
        }
      }
      x.putImageData(im, 0, 0);
    }
    return s;
  }

  draw(dt, t) {
    const ctx = this.ctx, W = this.W, H = this.H;
    if (!this.bg) return;
    let ox = 0, oy = 0;
    if (this.shakeT > 0) { this.shakeT -= dt; ox = Math.round((Math.random() - 0.5) * 6); oy = Math.round((Math.random() - 0.5) * 3); }
    this.lights = [];
    // zoom verso il bersaglio: sale subito e torna indietro morbido
    let s = 1, px = 0, py = 0;
    if (this.punch) {
      const P = this.punch; P.t += dt;
      const k = P.t / P.dur;
      if (k >= 1) this.punch = null;
      else { s = 1 + P.amp * (k < 0.15 ? k / 0.15 : (1 - (k - 0.15) / 0.85) ** 2); px = P.x; py = P.y; }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    ctx.setTransform(s, 0, 0, s, px * (1 - s) + ox, py * (1 - s) + oy);
    // fotogrammi d'impatto: prima sagome nere su bianco, poi l'inverso, come nei colpi decisivi dei 16-bit
    if (this.impactT > 0) {
      const first = this.impactT > 0.055;
      this.impactT -= dt;
      ctx.fillStyle = first ? '#fff6e0' : '#100810'; ctx.fillRect(-W, -H, W * 3, H * 3);
      const sil = first ? '#100810' : '#fff6e0';
      for (const e of [...this.units.values()].filter((x) => !this.gone(x) || x.deathT < 1).sort((a, b) => a.y - b.y)) {
        const { set, img } = this.frameOf(e);
        const face = e.isHero ? 1 : -1, x = Math.round(e.x - face * e.step * STEP), y = Math.round(e.y);
        const src = this.tinted(img, sil, 1);
        if (face < 0 && !set.noMirror) { ctx.save(); ctx.translate(x, 0); ctx.scale(-1, 1); ctx.drawImage(src, -set.fx, y - set.fy); ctx.restore(); }
        else ctx.drawImage(src, x - set.fx, y - set.fy);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      return;
    }
    ctx.drawImage(this.bg, 0, 0);
    drawBackdropAnim(ctx, this.scene, t, dt, (lx, ly, r, col, al) => this.light(lx, ly, r, col, al));
    // braci
    ctx.fillStyle = this.emberCol;
    for (const m of this.embers) {
      m.y -= m.v * dt; if (m.y < 0) { m.y = H; m.x = Math.random() * W; }
      ctx.globalAlpha = 0.5 + Math.sin(t * 3 + m.p) * 0.3;
      ctx.fillRect(Math.round(m.x + Math.sin(t + m.p) * 3), Math.round(m.y), 1, 1);
    }
    ctx.globalAlpha = 1;
    const list = [...this.units.values()].filter((e) => !(this.down(e) && !e.isHero && e.deathT >= 1)).sort((a, b) => a.y - b.y);
    // la griglia decide le posizioni ma non si disegna (drawGrid resta disponibile, ad esempio per il debug)
    // ombre a terra, retinate
    for (const e of list) {
      const w = Math.round(e.box.w * 0.42), h = Math.max(2, Math.round(w * 0.22));
      const cx = Math.round(e.x - (e.isHero ? 1 : -1) * e.step * STEP), cy = Math.round(e.y);
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      for (let y = -h; y <= h; y++) { const ww = Math.round(w * Math.sqrt(1 - (y * y) / (h * h + 0.01))); ctx.fillRect(cx - ww, cy + y, ww * 2 + 1, 1); }
    }
    for (const e of list) this.drawUnit(ctx, e, t);
    // scena scurita durante le magie (sotto gli effetti, che restano luminosi)
    if (this.dimHold > 0) this.dimHold -= dt; else this.dimTo = 0;
    this.dimA += (this.dimTo - this.dimA) * Math.min(1, dt * (this.dimTo > this.dimA ? 10 : 4));
    if (this.dimA > 0.01) { ctx.fillStyle = `rgba(6,4,14,${this.dimA.toFixed(3)})`; ctx.fillRect(-W, -H, W * 3, H * 3); }
    this.drawFx(ctx, dt);
    this.drawLights(ctx);
    // cursore a mano sul bersaglio sotto il mouse (o sul primo valido)
    if (this.targets.size) {
      const pick = this.targets.has(this.hoverId) ? this.hoverId : [...this.targets][0];
      const e = this.units.get(pick);
      // la punta del dito (bordo destro, 4-5 px dall'alto) tocca il fianco del bersaglio e ondeggia avanti e indietro
      if (e) ctx.drawImage(this.hand, Math.round(e.x - e.box.w / 2 - this.hand.width - 2 + Math.round(Math.sin(t * 10) * 1.5)), Math.round(e.y - e.box.h * 0.55 - 2));
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.flashA > 0) { ctx.globalAlpha = Math.min(1, this.flashA); ctx.fillStyle = this.flashCol; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; this.flashA = Math.max(0, this.flashA - dt * 2.4); }
    // mosaico d'ingresso: i blocchi si rimpiccioliscono fino al pixel
    if (this.mosaicT > 0) {
      const b = Math.max(1, Math.round(1 + (this.mosaicT / 0.75) * 15));
      if (b > 1) {
        const sw = Math.ceil(W / b), shh = Math.ceil(H / b);
        if (this.small.width !== sw || this.small.height !== shh) { this.small.width = sw; this.small.height = shh; }
        const sx = this.small.getContext('2d');
        sx.imageSmoothingEnabled = false;
        sx.drawImage(this.cv, 0, 0, sw * b, shh * b, 0, 0, sw, shh);
        ctx.drawImage(this.small, 0, 0, sw, shh, 0, 0, sw * b, shh * b);
      }
      this.mosaicT = Math.max(0, 0.75 - (performance.now() - this.mosaicAt) / 1000);
    }
  }

  // luci in somma additiva: aloni a quattro bande, così restano «a pixel» anche ingranditi
  drawLights(ctx) {
    if (!this.lights.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const L of this.lights) {
      const [r, g, b] = hexRgb(toHex(L.col));
      const grad = ctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.r);
      for (let i = 0; i < 4; i++) {
        const al = (L.a * (1 - i / 4) ** 2).toFixed(3);
        grad.addColorStop(i / 4, `rgba(${r},${g},${b},${al})`);
        grad.addColorStop((i + 1) / 4 - 0.001, `rgba(${r},${g},${b},${al})`);
      }
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(Math.floor(L.x - L.r), Math.floor(L.y - L.r), Math.ceil(L.r * 2) + 1, Math.ceil(L.r * 2) + 1);
    }
    ctx.restore();
  }

  drawUnit(ctx, e, t) {
    const u = e.u;
    const { set, img } = this.frameOf(e);
    const face = e.isHero ? 1 : -1; // gli sprite guardano a sinistra: i nemici si specchiano
    let x = e.x - face * e.step * STEP;
    if (e.shakeT > 0) x += Math.round(Math.sin(e.shakeT * 70) * 2);
    if (e.kbT > 0) x += face * Math.round(6 * Math.sin((e.kbT / 0.22) * Math.PI * 0.5)); // eroi a destra, nemici a sinistra
    const hopY = e.hop > 0 ? Math.sin((1 - e.hop / 0.5) * Math.PI) * 8 : 0;
    const y = Math.round(e.y - hopY);
    x = Math.round(x);
    // tinte di stato
    let col = null, a = 0;
    const blink = Math.floor(t * 16) % 2 === 0;
    if (e.flashT > 0) { col = '#ffffff'; a = 0.9; }
    else if (e.blinkT > 0 && blink) { col = '#ffffff'; a = 0.75; }
    else if (this.down(e) && !e.isHero) { col = '#c040a0'; a = Math.min(0.75, e.deathT * 2); }
    else if (this.down(e)) { col = '#404060'; a = 0.45; }
    else if (u.statuses?.frozen) { col = '#80d4ff'; a = 0.45; }
    else if (u.statuses?.poison) { col = '#60c060'; a = 0.25 + Math.sin(t * 4) * 0.1; }
    else if (u.broken > 0) { col = '#ffe070'; a = blink ? 0.22 : 0.08; }
    else if (this.targets.has(u.id)) { col = '#ffffff'; a = this.hoverId === u.id ? 0.35 : 0.12 + Math.sin(t * 7) * 0.1; }
    const dissolve = this.down(e) && !e.isHero ? Math.max(0, (e.deathT - 0.25) / 0.75) : 0;
    const src = a > 0 || dissolve > 0 ? this.tinted(img, col, a, dissolve) : img;
    if (face < 0 && !set.noMirror) { ctx.save(); ctx.translate(x, 0); ctx.scale(-1, 1); ctx.drawImage(src, -set.fx, y - set.fy); ctx.restore(); }
    else ctx.drawImage(src, x - set.fx, y - set.fy);
    // bagliore di chi lancia una magia
    if (e.anim === 'cast' && e.timed) {
      const c = ELCOL.luce;
      this.light(x, y - e.box.h * 0.5, 20 + Math.sin(t * 9) * 3, '#ffe8b0', 0.4);
      for (let k = 0; k < 6; k++) {
        const ang = t * 6 + (k * TAU) / 6, r = 10 + Math.sin(t * 9 + k) * 2;
        ctx.fillStyle = k % 2 ? '#ffffff' : c;
        ctx.fillRect(Math.round(x + Math.cos(ang) * r), Math.round(y - e.box.h * 0.5 + Math.sin(ang) * r * 0.6), 1, 1);
      }
    }
  }

  // effetti disegnati a pixel, uno per elemento
  drawFx(ctx, dt) {
    const px = (x, y, c, s = 1) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), s, s); };
    const line = (x0, y0, x1, y1, c, s = 1) => { const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))); for (let i = 0; i <= n; i++) px(x0 + ((x1 - x0) * i) / (n || 1), y0 + ((y1 - y0) * i) / (n || 1), c, s); };
    for (const f of this.fx) {
      f.t += dt;
      const p = Math.min(1, f.t / f.dur);
      const { x, y, col } = f;
      // ogni effetto accende la sua luce (vedi drawLights)
      const glow = { slash: ['#ffffff', 22, 0.5], pierce: ['#ffffff', 16, 0.45], blunt: ['#ffe8c0', 22, 0.45], fire: ['#ff8a30', 30, 0.5], ice: ['#7fd4ff', 28, 0.45], thunder: ['#fff4a0', 52, 0.5], light: ['#fff2b0', 40, 0.5], shadow: ['#a77bff', 26, 0.3], heal: ['#7dff9a', 30, 0.45], gather: [col, 22, 0.5] }[f.kind];
      if (glow) {
        const [gc, gr, ga] = glow;
        const fade = f.kind === 'gather' ? p : 1 - p;
        const flick = f.kind === 'thunder' ? (Math.random() < 0.5 ? 1 : 0.45) : f.kind === 'fire' ? 0.85 + Math.random() * 0.3 : 1;
        this.light(x, y - (f.kind === 'light' ? 10 : 2), gr * (f.kind === 'gather' ? 0.4 + p * 0.6 : 1), gc, ga * fade * flick);
      }
      switch (f.kind) {
        case 'slash': { // tre fendenti diagonali che si allungano e poi svaniscono dalla coda
          for (let k = -1; k <= 1; k++) {
            const L = 30, a0 = Math.max(0, p * 2 - 1) * L, a1 = Math.min(1, p * 2) * L;
            const sx = x + 12 * f.dir + k * 5, sy = y - 14;
            line(sx - a0 * f.dir * 0.8, sy + a0, sx - a1 * f.dir * 0.8, sy + a1, k ? col : '#ffffff', k ? 1 : 2);
          }
          break;
        }
        case 'pierce': {
          for (let k = 0; k < 3; k++) { const yy = y - 6 + k * 6, L = 18 * (1 - p); line(x - f.dir * (24 - p * 20), yy, x - f.dir * (24 - p * 20 - L), yy, '#ffffff'); }
          if (p > 0.5) px(x - 1, y - 1, '#ffffff', 3);
          break;
        }
        case 'blunt': {
          const r = 3 + p * 12;
          for (let k = 0; k < 8; k++) { const a = (k * TAU) / 8; line(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, x + Math.cos(a) * r, y + Math.sin(a) * r, k % 2 ? col : '#ffffff'); }
          break;
        }
        case 'fire': {
          if (f.t < f.dur * 0.7) for (let k = 0; k < 3; k++) this.parts.push({ x: x + (Math.random() - 0.5) * 22, y: y + 10 - Math.random() * 6, vx: (Math.random() - 0.5) * 10, vy: -30 - Math.random() * 30, g: -10, life: 0.45, max: 0.45, fire: true, s: 2 });
          break;
        }
        case 'ice': {
          for (let k = 0; k < 6; k++) {
            const a = (k * TAU) / 6 + f.seed, r = (1 - Math.min(1, p * 1.6)) * 26;
            const sx = x + Math.cos(a) * r, sy = y + Math.sin(a) * r * 0.7;
            px(sx, sy - 2, '#ffffff'); px(sx - 1, sy, col, 3); px(sx, sy + 2, '#5aa8d8');
          }
          if (p > 0.62 && !f.burst) { f.burst = true; this.spark(x, y, '#d8f4ff', 18, 50, 0, 0.4); }
          break;
        }
        case 'thunder': {
          if (Math.floor(f.t / 0.05) !== f.last) { f.last = Math.floor(f.t / 0.05); f.path = []; let cx = x; for (let yy = 0; yy < y; yy += 6) { f.path.push([cx, yy]); cx += (Math.random() - 0.5) * 12; } f.path.push([x, y]); }
          if (p < 0.8) for (let k = 0; k < f.path.length - 1; k++) { const [a, b] = f.path[k], [c2, d2] = f.path[k + 1]; line(a, b, c2, d2, '#ffffff', 2); line(a + 1, b, c2 + 1, d2, col); }
          if (p > 0.3 && !f.burst) { f.burst = true; this.spark(x, y, col, 16, 60, 10, 0.35); }
          break;
        }
        case 'light': {
          const w = Math.round(14 * (1 - p)) + 1;
          for (let yy = 0; yy < y + 4; yy++) for (let xx = -w; xx <= w; xx++) if ((xx + yy) % 2 === 0 || Math.abs(xx) < w / 2) px(x + xx, yy, Math.abs(xx) < w / 3 ? '#ffffff' : col);
          if (Math.random() < 0.6) this.spark(x + (Math.random() - 0.5) * 20, y - Math.random() * 30, '#fff8d0', 1, 10, 20, 0.5);
          break;
        }
        case 'shadow': {
          for (let k = 0; k < 10; k++) { const a = f.seed + k * 0.63 + p * 6, r = (1 - p) * 26 + 2; px(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.7, k % 3 ? col : '#40205a', 2); }
          break;
        }
        case 'heal': {
          if (f.t < f.dur * 0.7 && Math.random() < 0.8) this.parts.push({ x: x + (Math.random() - 0.5) * 22, y: y - Math.random() * 10, vx: 0, vy: -26 - Math.random() * 14, g: 0, life: 0.6, max: 0.6, col: Math.random() < 0.5 ? col : '#ffffff', s: 1, plus: true });
          const r = Math.round(6 + p * 14);
          if (p < 0.6) for (let k = 0; k < 16; k++) { const a = (k * TAU) / 16; px(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.35, col); }
          break;
        }
        case 'gather': { // particelle che convergono su chi lancia
          for (let k = 0; k < 8; k++) { const a = f.seed + (k * TAU) / 8 + p * 2, r = (1 - p) * 28; px(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.8, k % 2 ? '#ffffff' : col); }
          break;
        }
      }
    }
    this.fx = this.fx.filter((f) => f.t < f.dur);
    // proiettili: frecce o sfere di energia con scia
    for (const p of this.projs) {
      p.t += dt;
      if (p.t < 0) continue;
      const k = Math.min(1, p.t / p.dur);
      const X = p.from.x + (p.to.x - p.from.x) * k, Y = p.from.y + (p.to.y - p.from.y) * k - Math.sin(k * Math.PI) * (p.arrow ? 10 : 4);
      if (p.arrow) { const d = Math.sign(p.to.x - p.from.x); line(X - d * 6, Y, X, Y, '#e8dcc0'); px(X, Y - 1, '#ffffff'); px(X, Y + 1, '#ffffff'); }
      else { this.light(X, Y, 14, p.col, 0.55); px(X - 1, Y - 1, p.col, 3); px(X, Y, '#ffffff'); this.parts.push({ x: X, y: Y, vx: 0, vy: 0, g: 0, life: 0.18, max: 0.18, col: p.col, s: 1 }); }
      if (k >= 1) { p.done = true; this.spark(p.to.x, p.to.y, p.col, 10, 40, 0, 0.3); }
    }
    this.projs = this.projs.filter((p) => !p.done);
    // particelle
    for (const q of this.parts) {
      q.life -= dt; q.vy += q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt;
      const f = q.life / q.max;
      let c = q.col;
      if (q.fire && f > 0.4) this.light(q.x, q.y, 6, '#ff7a20', 0.18 * f);
      if (q.fire) c = f > 0.75 ? '#fff2a0' : f > 0.5 ? '#ffb030' : f > 0.25 ? '#ff6020' : '#a02010';
      if (q.plus) { px(q.x, q.y - 1, c); px(q.x - 1, q.y, c); px(q.x + 1, q.y, c); px(q.x, q.y, c); px(q.x, q.y + 1, c); }
      else px(q.x, q.y, c, q.fire && f < 0.5 ? 1 : q.s);
    }
    this.parts = this.parts.filter((q) => q.life > 0);
  }

  updateLabels() {
    const shown = [];
    for (const e of this.units.values()) {
      const vis = this._active && !(this.down(e) && !e.isHero && e.deathT > 0.2);
      e.label.style.display = vis ? '' : 'none';
      if (!vis) continue;
      const html = this.labelHtml(e.u);
      if (html !== e.lastHtml) { e.label.innerHTML = html; e.lastHtml = html; e.lw = e.label.offsetWidth; e.lh = e.label.offsetHeight; }
      if (!html.trim()) continue;
      const cx = (e.x - (e.isHero ? 1 : -1) * e.step * STEP) * this.S, by = (e.y - e.box.h - 6) * this.S;
      shown.push({ e, cx, by, w: e.lw || e.label.offsetWidth, h: e.lh || e.label.offsetHeight });
    }
    // etichette che si toccherebbero: si scostano di lato quanto basta (dall'alto verso il basso)
    shown.sort((a, b) => a.by - b.by);
    for (let pass = 0; pass < 6; pass++) for (let i = 0; i < shown.length; i++) for (let j = 0; j < i; j++) {
      const A = shown[j], B = shown[i];
      const ox = Math.min(A.cx + A.w / 2, B.cx + B.w / 2) - Math.max(A.cx - A.w / 2, B.cx - B.w / 2);
      const oy = Math.min(A.by, B.by) - Math.max(A.by - A.h, B.by - B.h);
      if (ox > -4 && oy > 0) {
        const push = ox + 6, dir = B.cx >= A.cx ? 1 : -1;
        B.cx += dir * push * 0.5; A.cx -= dir * push * 0.5;
      }
    }
    for (const L of shown) {
      const cx = Math.max(L.w / 2 + 4, Math.min(innerWidth - L.w / 2 - 4, L.cx));
      L.e.label.style.transform = `translate(${Math.round(cx)}px, ${Math.round(L.by)}px) translate(-50%, -100%)`;
    }
  }

  labelHtml(u) {
    const st = Object.keys(u.statuses || {}).map((k) => `<span title="${STATUSES[k]?.name}">${STATUSES[k]?.icon || '?'}</span>`).join('');
    // eroi: il nome è già nelle schede in basso, sopra la testa solo slancio e stati
    if (u.side === 'hero') return `${u.charge ? `<div class="ul-name"><b class="chg">${'◆'.repeat(u.charge)}</b></div>` : ''}<div class="ul-st">${st}</div>`;
    const d = ENEMIES[u.enemyId];
    const weak = d.weak.map((w) => (u.known.includes(w) ? `<i style="color:${ELEMENTS[w].color}" title="${ELEMENTS[w].name}">${ELEMENTS[w].icon}</i>` : '<i class="unk">?</i>')).join('');
    const guard = u.broken > 0 ? '<span class="guard broken">SPEZZATO</span>' : `<span class="guard" title="Guardia: colpisci le debolezze per azzerarla">🛡${u.guard}</span>`;
    const hpPct = Math.max(0, (u.hp / u.maxHp) * 100);
    return `<div class="ul-name">${u.name}</div><div class="ul-row">${guard}<span class="weak">${weak}</span></div><div class="ul-hp"><div style="width:${hpPct}%"></div></div><div class="ul-st">${st}</div>`;
  }
}
