// Eroi in pixel art da qualunque direzione: ogni eroe è un piccolo modello fatto di sfere, ellissoidi e
// capsule, «fotografato» a bassa risoluzione con una camera ortografica. Ombreggiatura a fasce,
// contorno scuro e linee interne dove un pezzo copre l'altro: il risultato si legge come uno sprite
// 16-bit ma si può girare in 8 direzioni (mappa) e guardare di tre quarti (battaglia).
// La profondità è vera, quindi braccia, armi e oggetti non si compenetrano mai nel disegno.
import { shade } from './rigparts.js';

// ---------- vettori ----------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// inclinazione in avanti (la cima va verso +z) e rotazione attorno alla verticale
const pitchF = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]; };
const yawR = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]; };
// direzione di un arto: 0 = giù, pitch positivo = in avanti/su; roll apre verso l'esterno; inward lo porta verso il centro
function limbDir(side, pitch, roll = 0, inward = 0) {
  let v = [0, -Math.cos(pitch), Math.sin(pitch)];
  const r = side * roll; // side −1 = sinistra (x−), +1 = destra (x+)
  v = [v[0] * Math.cos(r) - v[1] * Math.sin(r), v[0] * Math.sin(r) + v[1] * Math.cos(r), v[2]];
  return yawR(v, -side * inward);
}

// ---------- proporzioni (unità = pixel) ----------
const B = {
  hipY: 10, hipX: 2.4, thigh: 5, shin: 4.4,
  chestY: 16.6, neckY: 21, headY: 27.6, headR: [7, 6.6, 6.4],
  shoulder: [5.2, 19.4], upper: 4.4, fore: 4, handR: 1.5,
};

// ---------- colori ----------
const EL_GLOW = { fuoco: '#ff7a2f', gelo: '#7fd4ff', fulmine: '#ffe45c', luce: '#fff2b0', ombra: '#a77bff' };
function tierLook(s) {
  const t = Math.max(1, Math.min(4, s.wtier || (s.enemy ? 2 : 1))); // i nemici impugnano acciaio
  const el = EL_GLOW[s.wel];
  return {
    t,
    steel: ['#a8a8ac', '#c8ccd4', '#b4c4e4', '#f4ecd0'][t - 1],
    guard: ['#6a6e78', '#c9a24a', '#d8dce8', '#ffd85a'][t - 1], gem: el || ['#6a4a3a', '#a02a3a', '#3a7ad8', '#ffe45c'][t - 1],
    wood: ['#7a5a3a', '#8a6a42', '#4a3a5a', '#e8d8b0'][t - 1], orb: el || (s.enemy && s.glow) || ['#8fe3ff', '#9fe8ff', '#ff9aff', '#ffe45c'][t - 1],
  };
}
function colors(s) {
  const plate = s.outfit === 'plate', hood = s.outfit === 'hood';
  const steel = s.steel || '#9aa0ac';
  const sleeve = s.tf?.includes('glassArm') ? '#9fe8ff' : plate ? steel : hood ? '#3a3440' : s.cloth;
  return {
    skin: s.skin, hair: s.hair || '#2a2228', cloth: s.cloth, trim: s.trim, steel, sleeve,
    glove: s.outfit === 'ranger' || hood ? '#5a3a22' : plate ? shade(steel, 0.08) : sleeve,
    hand: s.tf?.includes('glassArm') ? '#e8ffff' : s.skin,
    pants: plate ? shade(steel, -0.2) : hood ? '#2a2630' : shade(s.cloth, -0.45),
    boot: plate ? '#5a5e6a' : '#4a3226', leather: '#4a3424',
  };
}

// ---------- modello ----------
// prim: { t: 'e' (ellissoide) | 'c' (capsula), c/r/m oppure a/b/r, col, g (gruppo per le linee interne), emit }
function buildModel(s, P) {
  const C = colors(s), T = tierLook(s);
  const prims = [];
  const lean = P.lean || 0, twist = P.twist || 0, bob = P.bob || 0;
  const hip = [0, B.hipY + bob, P.rootZ || 0];
  // trasformazioni: corpo superiore (inclinazione e torsione attorno all'anca), testa
  const upR = (v) => yawR(pitchF(v, lean), twist);
  const up = (p) => add(hip, upR(sub(p, [0, B.hipY, 0])));
  const neck = up([0, B.neckY, 0]);
  const headC = add(neck, upR(yawR(pitchF([0, B.headY - B.neckY, 0], P.headPitch || 0), P.headYaw || 0)));
  const headR = (v) => upR(yawR(pitchF(v, P.headPitch || 0), P.headYaw || 0));
  const head = (p) => add(headC, headR(p)); // p relativo al centro della testa
  const basisUp = [upR([1, 0, 0]), upR([0, 1, 0]), upR([0, 0, 1])];
  const basisHead = [headR([1, 0, 0]), headR([0, 1, 0]), headR([0, 0, 1])];
  const E = (c, r, col, g, extra = {}) => prims.push({ t: 'e', c, r, m: extra.m || basisUp, col, g, emit: extra.emit });
  const Cp = (a, b, r, col, g, extra = {}) => prims.push({ t: 'c', a, b, r, col, g, emit: extra.emit });
  const EH = (p, r, col, g = 'hair', extra = {}) => E(head(p), r, col, g, { m: basisHead, ...extra });
  const robe = s.outfit === 'robe' || s.outfit === 'cleric';

  // --- gambe ---
  for (const side of [-1, 1]) {
    const L = side < 0 ? P.legL : P.legR;
    const hj = add(hip, [side * B.hipX, -0.5, 0]);
    const knee = add(hj, mul(limbDir(side, L.pitch, 0.04), B.thigh));
    const ankle = add(knee, mul(limbDir(side, L.pitch - (L.knee || 0), 0.02), B.shin));
    Cp(hj, knee, 1.9, C.pants, 'leg' + side);
    Cp(knee, ankle, 1.6, C.pants, 'leg' + side);
    if (s.outfit === 'plate') E(add(knee, [0, 0, 1.2]), [1.3, 1.2, 0.9], shade(C.steel, 0.15), 'leg' + side);
    E(add(ankle, [0, -0.2, 0.9]), [1.8, 1.4, 2.5], C.boot, 'leg' + side, { m: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] });
  }
  // --- busto e abiti ---
  const torsoCol = s.outfit === 'plate' ? C.steel : s.outfit === 'hood' ? '#3a3440' : C.cloth;
  E(up([0, B.chestY, 0]), [5, 4.6, 3.6], torsoCol, 'torso');
  E(up([0, 12.6, 0]), [4.3, 3, 3.1], s.outfit === 'plate' ? shade(C.steel, -0.15) : robe ? C.cloth : torsoCol, 'torso');
  Cp(up([0, 19.5, 0]), neck, 1.6, shade(C.skin, -0.15), 'torso');
  switch (s.outfit) {
    case 'plate':
      E(up([0, 11.4, 0.3]), [4.6, 3.4, 3.4], C.cloth, 'torso'); // tabarda
      E(up([0, B.chestY + 0.4, 0]), [5.3, 4.4, 3.9], C.steel, 'torso');
      E(up([-1.6, B.chestY + 1, 3.5]), [1.2, 1.2, 0.5], C.trim, 'torso'); // stemma
      break;
    case 'hood':
      E(up([0, 20.2, 0]), [4.3, 1.8, 3.5], C.cloth, 'torso'); // sciarpa
      Cp(up([-4, 20, 3]), up([4, 13, 3]), 0.6, '#6a4a2a', 'torso');
      break;
    case 'coat':
      E(up([0, 17.6, 2.1]), [2.2, 3.6, 1.9], '#ece4cc', 'torso');
      for (const y of [18.5, 16, 13.5]) E(up([1.4, y, 3.4]), [0.6, 0.6, 0.5], C.trim, 'torso');
      E(up([0, 10.2, -0.6]), [4.8, 4, 3.6], C.cloth, 'torso'); // falde
      break;
    case 'ranger':
    default:
      E(up([0, 20, 0]), [4.4, 1.6, 3.4], shade(C.cloth, -0.3), 'torso'); // colletto
      E(up([0, 11.4, 0]), [4.6, 3.4, 3.4], C.cloth, 'torso'); // tunica
      Cp(up([-4, 20, 3]), up([4, 13, 3]), 0.6, '#6a4a2a', 'torso');
      break;
  }
  if (robe) {
    E(up([0, 6.6, 0]), [5.6, 7.6, 4.6], C.cloth, 'robe');
    E(up([0, 0.9, 0]), [5.9, 0.9, 4.9], C.trim, 'robe');
    if (s.outfit === 'cleric') { for (const x of [-2.2, 2.2]) Cp(up([x, 19, 3.2]), up([x * 1.3, 1.6, 4.3]), 0.7, C.trim, 'robe'); E(up([0, 16, 3.6]), [1.6, 1.6, 0.4], '#fff2b0', 'torso'); }
    else Cp(up([0, 19, 3.4]), up([0, 1.6, 4.4]), 0.7, C.trim, 'robe');
  }
  // cintura
  E(up([0, 13.6, 0]), [4.7, 0.9, 3.5], C.leather, 'torso');
  E(up([0, 13.6, 3.4]), [0.9, 0.9, 0.4], C.trim, 'torso');
  if (s.tf?.includes('emberHeart')) E(up([-1, B.chestY, 3.7]), [1.3, 1.3, 0.4], '#ff7a2f', 'torso', { emit: true });
  if (s.tf?.includes('saltSkin')) for (const p of [[2.5, 18, 3.2], [-3, 14, 2.8]]) E(up(p), [0.5, 0.5, 0.5], '#ffffff', 'torso');
  // mantello, faretra, ali
  if (s.cloak) {
    E(up([0, 19.6, -1.6]), [5.6, 2, 3], shade(C.cloth, -0.2), 'cloak');
    E(up([0, 12.8, -3.5]), [5.2, 8, 1.1], shade(C.cloth, -0.3), 'cloak');
    E(up([0, 5, -3.8]), [5.4, 0.9, 1.2], C.trim, 'cloak');
  }
  if (s.quiver) {
    Cp(up([2.4, 21.5, -3.6]), up([-1.2, 12.5, -3.6]), 1.5, '#6a4a2a', 'quiver');
    for (const dx of [1.8, 3]) Cp(up([dx, 22, -3.6]), up([dx + 0.6, 24, -3.6]), 0.5, '#e8e0c8', 'quiver');
  }
  if (s.tf?.includes('ashWings')) for (const side of [-1, 1]) E(up([side * 5, 19, -4.2]), [5, 6, 0.8], '#7a7470', 'wings', { m: [upR([Math.cos(0.5), 0, side * Math.sin(0.5)]), upR([0, 1, 0]), upR([-side * Math.sin(0.5), 0, Math.cos(0.5)])] });

  // --- testa ---
  const [hx, hy, hz] = B.headR;
  if (s.head !== 'lanternHead') EH([0, 0, 0], [hx, hy, hz], C.skin, 'head'); // la testa-lanterna sostituisce la testa
  const covered = ['cappuccio', 'hoodDark', 'helmFull', 'lanternHead', 'veil'].includes(s.head);
  const capped = covered || s.head === 'elmo';
  // barba
  if (s.beard === 'corta' || s.beard === 'lunga') EH([0, -4, 3.6], s.beard === 'lunga' ? [4.4, 4.6, 2.8] : [4.6, 3, 2.8], C.hair, 'beard');
  if (s.beard === 'baffi') EH([0, -2.6, 5.9], [2.4, 0.8, 0.8], C.hair, 'beard');
  if (s.beard === 'pizzetto') EH([0, -5.6, 4.6], [1.4, 1.8, 1.3], C.hair, 'beard');
  // capelli
  if (!capped) {
    const H = C.hair;
    switch (s.hairStyle) {
      case 'rasati': EH([0, 1.6, -0.6], [hx + 0.3, hy - 0.6, hz + 0.1], H); break;
      case 'cresta':
        EH([0, 1.4, -0.8], [hx + 0.2, hy - 1, hz], shade(H, -0.25));
        for (let i = 0; i < 5; i++) EH([0, 6 + Math.sin(i * 0.9) * 0.6, 3.2 - i * 2], [1.2, 2.6, 1.3], H);
        break;
      case 'ricci':
        EH([0, 1, -1.2], [hx + 0.4, hy, hz + 0.2], H);
        for (const [x, y, z] of [[-5, 3, 2], [5, 3, 2], [0, 5.5, 2.5], [-3.5, 5, -2], [3.5, 5, -2], [0, 2, -5.5], [-6, -1, -1], [6, -1, -1]]) EH([x, y, z], [2.6, 2.6, 2.6], H);
        break;
      default:
        EH([0, 1.3, -1.2], [hx + 0.6, hy - 0.2, hz + 0.6], H); // calotta
        EH([0, 3.6, 3.6], [hx - 1.2, 2.2, 2.4], H); // frangia
        EH([-4.4, 1.2, 3.4], [1.6, 3, 1.6], H); EH([4.4, 1.2, 3.4], [1.6, 3, 1.6], H); // ciocche ai lati
        if (s.hairStyle === 'spettinati') for (const [x, y, z, rx] of [[-4, 6, 2, 0.5], [2, 7, 1, -0.3], [5, 4, -3, -0.6], [-2, 5, -5, 0.4]]) EH([x, y, z], [1.4, 3, 1.4], H, 'hair', { m: [headR([Math.cos(rx), Math.sin(rx), 0]), headR([-Math.sin(rx), Math.cos(rx), 0]), headR([0, 0, 1])] });
        if (s.hairStyle === 'lunghi') { EH([0, -3, -3.4], [hx + 0.4, 6.5, 3.6], H); EH([-5.6, -3, 1], [1.5, 4, 2], H); EH([5.6, -3, 1], [1.5, 4, 2], H); }
        if (s.hairStyle === 'chignon') EH([0, 4.5, -5.8], [2.6, 2.6, 2.4], H);
        if (s.hairStyle === 'coda') { EH([0, 1, -6.4], [1.3, 1.3, 1.3], C.trim); for (let i = 0; i < 4; i++) EH([0, -1 - i * 2.4, -7.2 - i * 0.3], [1.6 - i * 0.15, 1.8, 1.5], H); }
        if (s.hairStyle === 'treccia') { for (let i = 0; i < 5; i++) EH([0, -0.5 - i * 2, -7 - i * 0.2], [1.4, 1.3, 1.3], i % 2 ? shade(H, -0.2) : H); EH([0, -10.6, -8], [1, 1, 1], C.trim); }
    }
  } else if (s.head === 'elmo') EH([0, 3.6, 3.8], [hx - 2, 1.6, 2], C.hair); // frangia sotto l'elmo
  // copricapi
  const cl = C.cloth, tr = C.trim;
  switch (s.head) {
    case 'elmo':
      EH([0, 2.6, -0.9], [hx + 0.8, hy - 0.9, hz + 0.7], '#9aa0ac', 'hat');
      EH([0, 2.2, 0], [hx + 0.9, 0.9, hz + 0.9], tr, 'hat');
      EH([0, hy + 0.8, -0.5], [1, 2, 3], tr, 'hat'); // cresta
      for (const x of [-hx + 0.4, hx - 0.4]) EH([x, -2.4, 2.4], [1, 2.6, 1.6], '#9aa0ac', 'hat');
      break;
    case 'cappuccio': case 'hoodDark':
      EH([0, 1.4, -1.6], [hx + 1.4, hy + 1, hz + 1.2], cl, 'hat');
      EH([0, 3.4, -6.5], [2.4, 2.4, 2.4], cl, 'hat'); // punta del cappuccio
      EH([0, 4.4, 3.6], [hx - 0.6, 1.6, 2.6], shade(cl, -0.2), 'hat'); // bordo sulla fronte
      if (s.head === 'hoodDark') EH([0, -0.5, 4.8], [4.5, 4.5, 1.6], '#120c12', 'visor'); // buio dentro il cappuccio
      break;
    case 'bandana':
      EH([0, 2.6, -0.4], [hx + 0.5, hy - 1.8, hz + 0.5], s.bandana || tr, 'hat');
      EH([0, 1.4, 0], [hx + 0.6, 0.8, hz + 0.6], shade(s.bandana || tr, -0.25), 'hat');
      Cp(head([0, 1.6, -hz - 0.4]), head([-1.4, -2.4, -hz - 2.2]), 0.8, s.bandana || tr, 'hat');
      Cp(head([0, 1.6, -hz - 0.4]), head([1.6, -1.6, -hz - 2.4]), 0.7, s.bandana || tr, 'hat');
      break;
    case 'helmFull': { // elmo chiuso con la fessura degli occhi
      const st = s.steel || '#5c5c66';
      EH([0, 0.4, -0.2], [hx + 0.9, hy + 0.7, hz + 0.9], st, 'hat');
      EH([0, -0.6, 1.2], [hx + 0.5, 1, hz], '#0a0a10', 'visor'); // fessura che gira sul davanti
      for (const y of [-3, -4.6]) EH([0, y, hz + 0.1], [hx - 2.4, 0.4, 0.9], shade(st, -0.35), 'hat');
      EH([0, hy + 1.2, -0.6], [0.9, 1.8, 3.2], tr, 'hat');
      break;
    }
    case 'lanternHead': { // la testa è una lanterna accesa
      EH([0, 0, 0], [hx - 0.4, hy, hz - 0.4], s.glow || '#ffb547', 'visor', { emit: true });
      for (const [bx, bz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) Cp(head([bx * (hx - 1), hy, bz * (hz - 1)]), head([bx * (hx - 1), -hy, bz * (hz - 1)]), 0.8, '#3a3438', 'hat');
      EH([0, hy + 0.6, 0], [hx + 0.6, 1.4, hz + 0.6], '#5a4a3a', 'hat');
      EH([0, -hy - 0.4, 0], [hx + 0.4, 1.2, hz + 0.4], '#5a4a3a', 'hat');
      Cp(head([0, hy + 1.6, 0]), head([0, hy + 4, 0]), 0.5, '#3a3036', 'hat');
      break;
    }
    case 'veil': // velo che copre il volto e scende sulle spalle
      EH([0, -0.8, 0.2], [hx + 1, hy + 2.6, hz + 1], s.veil || '#1a1420', 'visor');
      E(add(neck, upR([0, -1.5, -1.5])), [5.8, 4, 4], s.veil || '#1a1420', 'hat');
      EH([0, hy + 0.4, 0], [hx - 1, 1, hz - 1], tr, 'hat');
      break;
    case 'cappello':
      EH([0, 3, 0], [hx + 4, 0.8, hz + 4], cl, 'hat'); // falda
      EH([0, 3.6, 0], [hx + 1.2, 0.9, hz + 1.2], tr, 'hat');
      EH([0, 6.4, -0.4], [5.2, 3, 5], cl, 'hat');
      EH([0, 9.6, -1.2], [3.4, 2.6, 3.4], cl, 'hat');
      EH([0, 12, -2.4], [2, 2, 2], cl, 'hat');
      EH([0, 13.4, -4.4], [1.2, 1.2, 1.6], cl, 'hat'); // punta piegata
      break;
    case 'mitra': case 'mitreTall':
      EH([0, 6, -0.4], [3.4, 6, 4.4], cl, 'hat', { m: basisHead });
      EH([0, 3.2, 0], [hx + 0.4, 1, hz + 0.4], tr, 'hat');
      EH([0, 7, 4], [0.8, 4, 0.6], tr, 'hat');
      break;
    case 'piuma':
      EH([0.8, 4.4, -0.6], [hx + 0.8, 2.8, hz + 0.6], cl, 'hat');
      EH([0, 3, 0], [hx + 0.6, 0.8, hz + 0.6], tr, 'hat');
      Cp(head([3, 5.5, -2]), head([7, 11, -5]), 0.9, '#e3c06b', 'hat');
      break;
    case 'fascia':
      EH([0, 2.2, 0], [hx + 0.5, 1, hz + 0.5], tr, 'hat');
      Cp(head([0, 2, -hz - 0.3]), head([1.2, -2.5, -hz - 2]), 0.8, tr, 'hat');
      break;
    case 'corona':
      EH([0, 3, 0], [hx + 0.3, 0.9, hz + 0.3], '#d9a83a', 'hat');
      for (const a of [-0.8, 0, 0.8]) EH([Math.sin(a) * hx, 4.6, Math.cos(a) * hz], [0.8, 1.4, 0.6], '#d9a83a', 'hat');
      EH([0, 3, hz + 0.6], [0.6, 0.6, 0.4], '#8fe3ff', 'hat');
      break;
    case 'benda':
      EH([0, 0.4, 0], [hx + 0.3, 0.6, hz + 0.3], '#2a1a14', 'hat', { m: [headR([Math.cos(0.35), Math.sin(0.35), 0]), headR([-Math.sin(0.35), Math.cos(0.35), 0]), headR([0, 0, 1])] });
      EH([-2.6, -0.5, 6], [1.6, 1.5, 0.8], '#1a1014', 'hat');
      break;
    case 'fiore':
      for (const [dx, dy] of [[0, 1.2], [1.2, 0], [0, -1.2], [-1.2, 0]]) EH([5.6 + dx * 0.4, 3.6 + dy, 2 + dx], [1, 1, 1], '#ff8ab0', 'hat');
      EH([5.8, 3.6, 2.4], [0.7, 0.7, 0.7], '#ffe45c', 'hat');
      break;
  }
  if (s.tf?.includes('halo')) for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; E(add(headC, [Math.cos(a) * 5, hy + 4, Math.sin(a) * 5]), [0.9, 0.5, 0.9], '#ffe45c', 'halo', { emit: true }); }

  // --- braccia ---
  const arm = (side, A) => {
    const sh = up([side * B.shoulder[0], B.shoulder[1], 0]);
    const d1 = upR(limbDir(side, A.pitch, A.roll ?? 0.16, A.inward || 0));
    const elbow = add(sh, mul(d1, B.upper));
    const d2 = upR(limbDir(side, A.pitch + (A.elbow || 0), A.roll ?? 0.16, (A.inward || 0) * 1.3));
    const hand = add(elbow, mul(d2, B.fore));
    const g = 'arm' + side;
    Cp(sh, elbow, 1.55, C.sleeve, g);
    if (s.outfit === 'plate') E(sh, [2.3, 2, 2.3], shade(C.steel, 0.1), g);
    Cp(elbow, hand, 1.4, C.glove, g);
    E(hand, [B.handR, B.handR, B.handR], C.hand, g);
    const dw = upR(limbDir(side, A.pitch + (A.elbow || 0) + (A.wrist || 0), A.roll ?? 0.16, (A.inward || 0) * 1.3));
    return { sh, elbow, hand, dw };
  };
  const W = arm(1, P.armW); // mano dell'arma: il lato rivolto alla camera quando l'eroe guarda a sinistra
  const O = arm(-1, P.armO);

  // --- arma ---
  const h = W.hand, u = W.dw;
  const perp = norm(Math.abs(u[1]) > 0.9 ? cross(u, [0, 0, 1]) : cross(u, [0, 1, 0]));
  const at = (k, j = 0) => add(add(h, mul(u, k)), mul(perp, j));
  const blade = (len, w, guard) => {
    Cp(at(-2), at(1.2), 0.8, C.leather, 'weapon');
    E(at(-2.6), [0.9, 0.9, 0.9], T.guard, 'weapon');
    Cp(at(1.8, -guard), at(1.8, guard), 0.7, T.guard, 'weapon');
    if (T.t >= 2) E(at(1.8), [0.6, 0.6, 0.6], T.gem, 'weapon', { emit: T.t >= 4 });
    Cp(at(2.4), at(2.4 + len), w, T.steel, 'blade');
  };
  switch (s.weapon) {
    case 'pugnale': blade(5 + T.t, 0.65, 1.3); break;
    case 'spadone': blade(16, 1.1, 3); break;
    case 'mazza':
      Cp(at(-1.5), at(8), 0.7, T.wood, 'weapon');
      E(at(9.6), [2.2, 2.2, 2.2], shade(T.steel, -0.1), 'weapon');
      for (const j of [-2.6, 2.6]) E(at(9.6, j), [0.7, 0.7, 0.7], shade(T.steel, -0.3), 'weapon');
      E(at(12), [0.7, 0.7, 0.7], shade(T.steel, -0.3), 'weapon');
      break;
    case 'bastone':
      Cp(at(-5), at(14), 0.75, T.wood, 'weapon');
      for (const j of [-1.4, 1.4]) Cp(at(13.5), at(16, j), 0.4, T.guard, 'weapon');
      E(at(16.4), [1.9, 1.9, 1.9], T.orb, 'orb', { emit: true });
      break;
    case 'lanterna': { // pende dritta dalla mano
      const top = add(h, [0, -1.6, 0]);
      Cp(h, top, 0.35, '#3a3036', 'weapon');
      E(add(top, [0, -0.7, 0]), [2.2, 0.6, 2.2], T.guard, 'weapon', { m: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] });
      E(add(top, [0, -3.4, 0]), [1.9, 2.2, 1.9], s.glow || '#fff2b0', 'lamp', { emit: true, m: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] });
      E(add(top, [0, -5.8, 0]), [2.2, 0.6, 2.2], T.guard, 'weapon', { m: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] });
      break;
    }
    case 'liuto': { // davanti al busto, il manico verso l'alto dal lato della mano che tasta
      const body = T.t >= 3 ? '#7a3a5a' : '#a0682f';
      E(up([-1.2, 13.4, 4.3]), [3.4, 3, 1.3], body, 'lute');
      E(up([-0.2, 15.6, 4.3]), [2.5, 2.2, 1.2], body, 'lute');
      E(up([-1, 14, 5.5]), [0.9, 0.9, 0.3], '#1a0e08', 'lute');
      Cp(up([0.6, 16.8, 4.5]), up([5.4, 22, 4.7]), 0.6, '#3a2410', 'lute');
      E(up([5.8, 22.6, 4.4]), [0.9, 1.4, 0.8], '#e8d8b0', 'lute');
      if (T.t >= 2) E(up([-2.6, 12.4, 5.3]), [0.6, 0.4, 0.3], T.guard, 'lute');
      break;
    }
    case 'arco': {
      // arco verticale nella mano; il ventre sporge in avanti e le punte tornano indietro
      const ax = upR([0, 1, 0]), fw = upR([0, 0, 1]);
      const pts = [];
      for (let i = 0; i <= 10; i++) { const t = -1 + i / 5; pts.push(add(add(h, mul(ax, 9 * t)), mul(fw, -2.6 * t * t))); }
      for (let i = 0; i < 10; i++) Cp(pts[i], pts[i + 1], 0.6, T.wood, 'bow');
      E(h, [0.9, 1.4, 0.9], C.leather, 'bow');
      const t1 = pts[0], t2 = pts[10];
      if (P.tense) {
        Cp(t1, O.hand, 0.3, '#e8e0c8', 'string'); Cp(t2, O.hand, 0.3, '#e8e0c8', 'string');
        Cp(O.hand, add(h, mul(fw, 3.5)), 0.35, T.steel, 'arrow');
        E(add(h, mul(fw, 4)), [0.6, 0.6, 0.9], '#e8e8f0', 'arrow');
      } else Cp(t1, t2, 0.3, '#e8e0c8', 'string');
      if (T.t >= 3) { E(t1, [0.6, 0.6, 0.6], T.gem, 'bow'); E(t2, [0.6, 0.6, 0.6], T.gem, 'bow'); }
      break;
    }
    default: blade(10 + T.t, 0.8, 2.4);
  }
  return { prims, headC, basisHead, neck, root: { pitch: P.rootPitch || 0, y: P.rootY || 0 } };
}

// ---------- ray casting ortografico ----------
function hitEll(p, o, d) {
  const [u, v, w] = p.m;
  const oc = sub(o, p.c);
  const O = [dot(oc, u) / p.r[0], dot(oc, v) / p.r[1], dot(oc, w) / p.r[2]];
  const D = [dot(d, u) / p.r[0], dot(d, v) / p.r[1], dot(d, w) / p.r[2]];
  const a = dot(D, D), b = dot(O, D), c = dot(O, O) - 1;
  const h = b * b - a * c;
  if (h < 0) return null;
  const t = (-b - Math.sqrt(h)) / a;
  if (t < 0) return null;
  const q = add(O, mul(D, t));
  const nl = [q[0] / p.r[0], q[1] / p.r[1], q[2] / p.r[2]];
  return { t, n: norm(add(add(mul(u, nl[0]), mul(v, nl[1])), mul(w, nl[2]))) };
}
function hitCap(p, o, d) {
  const ba = sub(p.b, p.a), oa = sub(o, p.a);
  const baba = dot(ba, ba), bard = dot(ba, d), baoa = dot(ba, oa), rdoa = dot(d, oa), oaoa = dot(oa, oa);
  const a = baba - bard * bard;
  let b = baba * rdoa - baoa * bard, c = baba * oaoa - baoa * baoa - p.r * p.r * baba;
  let h = b * b - a * c, t = -1;
  if (h >= 0 && Math.abs(a) > 1e-9) {
    t = (-b - Math.sqrt(h)) / a;
    const y = baoa + t * bard;
    if (!(y > 0 && y < baba)) t = -1;
  }
  if (t < 0) {
    for (const cc of [p.a, p.b]) {
      const oc = sub(o, cc);
      b = dot(d, oc); c = dot(oc, oc) - p.r * p.r; h = b * b - c;
      if (h > 0) { const tt = -b - Math.sqrt(h); if (tt > 0 && (t < 0 || tt < t)) t = tt; }
    }
  }
  if (t < 0) return null;
  const pos = add(o, mul(d, t));
  const k = Math.max(0, Math.min(1, dot(sub(pos, p.a), ba) / (baba || 1)));
  return { t, n: norm(sub(pos, add(p.a, mul(ba, k)))) };
}
function bound(p) {
  if (p.t === 'e') { const r = Math.max(...p.r); return { c: p.c, r }; }
  return { c: mul(add(p.a, p.b), 0.5), r: Math.hypot(...sub(p.b, p.a)) / 2 + p.r };
}

const PAL = new Map();
function tones(col) {
  let t = PAL.get(col);
  if (!t) { t = [shade(col, -0.36), shade(col, -0.17), col, shade(col, 0.16), shade(col, 0.34)]; PAL.set(col, t); }
  return t;
}
const LIGHT = norm([-0.45, 0.6, 0.7]); // dall'alto a sinistra, verso la camera
const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

// Disegna un fotogramma: facing = angolo dell'eroe rispetto alla camera (0 = di fronte, π/2 = guarda a sinistra),
// pitch = inclinazione della camera dall'alto. Ritorna una tela W×H con i piedi in (fx, fy).
export const FRAME = { W: 56, H: 60, fx: 28, fy: 52 };
// k ingrandisce la figura (nemici, boss); headK < 1 rimpicciolisce la testa rispetto al corpo (proporzioni meno chibi)
const HEAD_GROUPS = new Set(['head', 'hair', 'hat', 'beard', 'halo', 'visor']);
export function frameFor(k = 1) { return k === 1 ? FRAME : { W: Math.ceil(FRAME.W * k), H: Math.ceil(FRAME.H * k), fx: Math.ceil(FRAME.W * k / 2), fy: Math.ceil(FRAME.H * k) - Math.ceil(8 * k) }; }
export function renderHero(spec, pose, facing, pitch, { k = 1, headK = 1 } = {}) {
  const { W, H, fx, fy } = frameFor(k);
  const M = buildModel(spec, pose);
  if (k !== 1 || headK !== 1) {
    const n0 = M.neck, n1 = mul(n0, k), hk = k * headK;
    const tf = (p, head) => (head ? add(n1, mul(sub(p, n0), hk)) : mul(p, k));
    for (const p of M.prims) {
      const hd = HEAD_GROUPS.has(p.g), f = hd ? hk : k;
      if (p.t === 'e') { p.c = tf(p.c, hd); p.r = p.r.map((v) => v * f); } else { p.a = tf(p.a, hd); p.b = tf(p.b, hd); p.r *= f; }
    }
    M.headC = tf(M.headC, true); M.headS = hk; M.root.y *= k;
  }
  const HR = B.headR.map((v) => v * (M.headS || 1));
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  // dallo spazio dell'eroe a quello della camera (e ritorno, per i raggi)
  const rootP = M.root.pitch, rootY = M.root.y;
  const toCam = (p) => {
    let q = pitchF(p, rootP); q = [q[0], q[1] + rootY, q[2]];
    q = yawR(q, -facing);
    return [q[0], q[1] * cp - q[2] * sp, q[1] * sp + q[2] * cp];
  };
  const dirToChar = (v) => { let q = [v[0], v[1] * cp + v[2] * sp, -v[1] * sp + v[2] * cp]; q = yawR(q, facing); return pitchF(q, -rootP); };
  const ptToChar = (v) => { let q = [v[0], v[1] * cp + v[2] * sp, -v[1] * sp + v[2] * cp]; q = yawR(q, facing); q = [q[0], q[1] - rootY, q[2]]; return pitchF(q, -rootP); };
  const D = dirToChar([0, 0, -1]);
  const prims = M.prims.map((p) => ({ ...p, bd: bound(p) }));
  const N = W * H;
  const depth = new Float32Array(N).fill(Infinity), gid = new Int16Array(N).fill(-1), col = new Array(N);
  const groups = new Map(); const gi = (g) => { if (!groups.has(g)) groups.set(g, groups.size); return groups.get(g); };
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const X = px + 0.5 - fx, Y = fy - (py + 0.5);
    const o = ptToChar([X, Y, 200]);
    let best = null, bp = null;
    for (const p of prims) {
      // scarto rapido con la sfera che contiene il pezzo
      const oc = sub(o, p.bd.c), b = dot(oc, D), c = dot(oc, oc) - p.bd.r * p.bd.r;
      if (b * b - c < 0) continue;
      const hit = p.t === 'e' ? hitEll(p, o, D) : hitCap(p, o, D);
      if (hit && (!best || hit.t < best.t)) { best = hit; bp = p; }
    }
    if (!best) continue;
    const i = py * W + px;
    depth[i] = best.t; gid[i] = gi(bp.g);
    // normale in spazio camera per la luce
    let n = pitchF(best.n, rootP); n = yawR(n, -facing); n = [n[0], n[1] * cp - n[2] * sp, n[1] * sp + n[2] * cp];
    const v = dot(n, LIGHT), T = tones(bp.col);
    col[i] = bp.emit ? (v > 0.2 ? T[4] : T[3]) : v > 0.72 ? T[3] : v > 0.05 ? T[2] : v > -0.4 ? T[1] : T[0];
  }
  // occhi: due pixel scuri sulla faccia, solo se rivolti alla camera e non coperti
  // con eyesGlow (nemici) gli occhi brillano anche dentro cappucci, elmi e veli
  const glowEyes = spec.eyesGlow || (spec.head === 'veil' && spec.glow);
  const eyeCol = glowEyes || shade(spec.eyes || '#1a1418', -0.25);
  const eyeOk = new Set([groups.get('head'), ...(glowEyes ? [groups.get('visor')] : []), ...(spec.head === 'helmFull' ? [groups.get('hat')] : [])]);
  if (spec.head !== 'lanternHead' && (glowEyes || !['hoodDark', 'helmFull', 'veil'].includes(spec.head))) {
    for (const sd of [-1, 1]) {
      const a = sd * 0.42;
      const local = [Math.sin(a) * HR[0] * 0.97, -0.9 * (M.headS || 1), Math.cos(a) * HR[2] * 0.97];
      const [u, v, w] = M.basisHead;
      const pt = add(M.headC, add(add(mul(u, local[0]), mul(v, local[1])), mul(w, local[2])));
      const nrm = norm(add(add(mul(u, local[0] / HR[0]), mul(v, local[1] / HR[1])), mul(w, local[2] / HR[2])));
      const cpt = toCam(pt);
      let cn = pitchF(nrm, rootP); cn = yawR(cn, -facing); cn = [cn[0], cn[1] * cp - cn[2] * sp, cn[1] * sp + cn[2] * cp];
      if (cn[2] < 0.3) continue;
      const px = Math.floor(cpt[0] + fx), py = Math.floor(fy - cpt[1]);
      for (const yy of [py - 1, py]) {
        if (px < 0 || yy < 0 || px >= W || yy >= H) continue;
        const i = yy * W + px;
        if (!eyeOk.has(gid[i])) continue; // coperto da capelli, cappello o braccio
        col[i] = glowEyes ? (yy === py ? eyeCol : shade(eyeCol, 0.4)) : yy === py && spec.eyes && spec.eyes !== '#1a1418' ? spec.eyes : eyeCol;
      }
    }
  }
  // composizione con contorni: esterno scuro e linee dove un pezzo copre un altro più lontano
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), img = x.createImageData(W, H), d = img.data;
  const put = (i, hex, k = 1) => { const [r, g, b] = rgb(hex); d[i * 4] = r * k; d[i * 4 + 1] = g * k; d[i * 4 + 2] = Math.min(255, b * k + (k < 1 ? 14 : 0)); d[i * 4 + 3] = 255; };
  for (let i = 0; i < N; i++) if (col[i]) put(i, col[i]);
  const line = new Uint8Array(N);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const i = py * W + px;
    if (!col[i]) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const qx = px + dx, qy = py + dy;
      if (qx < 0 || qy < 0 || qx >= W || qy >= H) continue;
      const j = qy * W + qx;
      if (col[j] && gid[j] !== gid[i] && depth[i] - depth[j] > 2.2) { line[i] = 1; break; } // io sono dietro: bordo
    }
  }
  for (let i = 0; i < N; i++) if (line[i]) put(i, col[i], 0.42);
  // contorno esterno
  const out = new Uint8ClampedArray(d);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const i = py * W + px;
    if (col[i]) continue;
    const nb = [[px, py + 1], [px + 1, py], [px - 1, py], [px, py - 1]].find(([a, b]) => a >= 0 && b >= 0 && a < W && b < H && col[b * W + a]);
    if (!nb) continue;
    const [r, g, b] = rgb(col[nb[1] * W + nb[0]]);
    out[i * 4] = r * 0.28; out[i * 4 + 1] = g * 0.26; out[i * 4 + 2] = Math.min(255, b * 0.38 + 16); out[i * 4 + 3] = 255;
  }
  img.data.set(out);
  x.putImageData(img, 0, 0);
  return c;
}

// ---------- pose ----------
const REST_ARM = { pitch: 0.06, roll: 0.18, elbow: 0.25 };
const legs = (l, r) => ({ legL: l, legR: r });
const STAND = legs({ pitch: 0.02, knee: 0 }, { pitch: -0.02, knee: 0 });
// presa a riposo di ogni arma (braccio sinistro)
const HOLD = {
  spada: { pitch: 0.3, roll: 0.22, elbow: 0.85, wrist: 1.25 }, spadone: { pitch: 0.3, roll: 0.22, elbow: 0.85, wrist: 1.25 },
  pugnale: { pitch: 0.35, roll: 0.22, elbow: 0.9, wrist: 0.9 }, mazza: { pitch: 0.3, roll: 0.22, elbow: 0.85, wrist: 1.1 },
  bastone: { pitch: 0.35, roll: 0.2, elbow: 0.55, wrist: 2.25 }, lanterna: { pitch: 0.55, roll: 0.25, elbow: 0.45 },
  arco: { pitch: 0.12, roll: 0.26, elbow: 0.15, wrist: 0 }, liuto: { pitch: 1.05, roll: 0.05, inward: 0.55, elbow: 0.9, wrist: 0 },
};
const HOLD_O = { liuto: { pitch: 0.55, roll: 0.05, inward: 0.7, elbow: 1.3 } };
const melee = (w) => ['spada', 'spadone', 'pugnale', 'mazza'].includes(w);
// fotogrammi per animazione; ogni voce è una posa completa
export function heroPoses(spec, anim) {
  const w = spec.weapon, hold = HOLD[w] || HOLD.spada, other = HOLD_O[w] || REST_ARM;
  const base = { ...STAND, armW: hold, armO: other };
  switch (anim) {
    case 'walk': return [0, 1, 2, 3].map((i) => {
      const s = [0, 1, 0, -1][i];
      return { ...base, bob: i % 2 ? 0.6 : -0.3, lean: 0.06,
        legL: { pitch: 0.5 * s, knee: s < 0 ? 0.55 : 0.1 }, legR: { pitch: -0.5 * s, knee: s > 0 ? 0.55 : 0.1 },
        armO: HOLD_O[w] ? other : { ...REST_ARM, pitch: 0.45 * s }, armW: { ...hold, pitch: hold.pitch - (w === 'liuto' ? 0 : 0.15 * s) } };
    });
    case 'attack': {
      if (w === 'pugnale') return [
        { ...base, lean: 0.15, armW: { pitch: 1.2, roll: 0.15, elbow: 1.4, wrist: 0.4 }, legL: { pitch: 0.35, knee: 0.3 } },
        { ...base, lean: 0.3, rootZ: 2, armW: { pitch: 1.55, roll: 0.05, inward: 0.15, elbow: 0, wrist: 0 }, legL: { pitch: 0.5, knee: 0.4 }, legR: { pitch: -0.35, knee: 0.1 } },
        { ...base, lean: 0.15, armW: { pitch: 1.2, roll: 0.15, elbow: 1.4, wrist: 0.4 }, legL: { pitch: 0.35, knee: 0.3 } },
        { ...base, lean: 0.3, rootZ: 2, armW: { pitch: 1.5, roll: 0.05, inward: 0.25, elbow: 0, wrist: 0 }, legL: { pitch: 0.5, knee: 0.4 }, legR: { pitch: -0.35, knee: 0.1 } },
      ];
      if (melee(w)) return [
        { ...base, lean: -0.12, armW: { pitch: 2.7, roll: 0.25, elbow: 0.45, wrist: 0.5 }, armO: { ...REST_ARM, pitch: 0.5 }, legL: { pitch: 0.25, knee: 0.1 } },
        { ...base, lean: 0.32, rootZ: 2.5, armW: { pitch: 1.55, roll: 0.08, inward: 0.25, elbow: 0.1, wrist: 0.15 }, armO: { ...REST_ARM, pitch: -0.4 }, legL: { pitch: 0.55, knee: 0.45 }, legR: { pitch: -0.4, knee: 0.1 } },
        { ...base, lean: 0.26, rootZ: 2, armW: { pitch: 0.6, roll: 0.1, inward: 0.45, elbow: 0.15, wrist: 0.15 }, armO: { ...REST_ARM, pitch: -0.3 }, legL: { pitch: 0.5, knee: 0.4 }, legR: { pitch: -0.35, knee: 0.1 } },
      ];
      if (w === 'bastone') return [
        { ...base, lean: -0.08, armW: { pitch: 2.3, roll: 0.15, elbow: 0.3, wrist: 0.5 }, armO: { pitch: 2.1, roll: 0.1, inward: 0.3, elbow: 0.3 } },
        { ...base, lean: 0.2, rootZ: 1.5, armW: { pitch: 1.5, roll: 0.05, inward: 0.2, elbow: 0, wrist: 0.05 }, legL: { pitch: 0.4, knee: 0.3 } },
      ];
      if (w === 'lanterna') return [
        { ...base, lean: -0.05, armW: { pitch: -0.6, roll: 0.2, elbow: 0.2 } },
        { ...base, lean: 0.22, rootZ: 1.5, armW: { pitch: 1.7, roll: 0.1, inward: 0.2, elbow: 0.1 }, legL: { pitch: 0.4, knee: 0.3 } },
      ];
      if (w === 'arco') {
        const bowArm = { pitch: 1.55, roll: 0.02, inward: 0.05, elbow: 0, wrist: 0 };
        return [
          { ...base, tense: true, armW: bowArm, armO: { pitch: 1.5, roll: 0, inward: 0.85, elbow: 1.5 }, legL: { pitch: 0.25, knee: 0 }, legR: { pitch: -0.2, knee: 0 } },
          { ...base, tense: true, armW: bowArm, armO: { pitch: 1.45, roll: 0, inward: 0.6, elbow: 1.65 }, legL: { pitch: 0.25, knee: 0 }, legR: { pitch: -0.2, knee: 0 } },
          { ...base, armW: bowArm, armO: { pitch: 0.9, roll: 0.4, inward: 0, elbow: 0.3 }, legL: { pitch: 0.25, knee: 0 }, legR: { pitch: -0.2, knee: 0 } },
        ];
      }
      if (w === 'liuto') return [0, 1, 2, 3].map((i) => ({ ...base, bob: i % 2 ? -0.4 : 0, armO: { ...other, elbow: i % 2 ? 1.0 : 1.5 } }));
      return [base];
    }
    case 'cast': {
      const up = (k) => ({ ...base, bob: k ? 0.5 : 0, headPitch: -0.12,
        armW: w === 'liuto' ? hold : { pitch: 2.05 + k * 0.1, roll: 0.1, inward: 0.32, elbow: 0.2, wrist: Math.PI - 2.25 - k * 0.1 },
        armO: { pitch: 2.05 + k * 0.1, roll: 0.1, inward: 0.32, elbow: 0.2 } });
      return [up(0), up(1)];
    }
    case 'hurt': return [{ ...base, lean: -0.35, rootZ: -2, headPitch: -0.25, armW: { ...hold, pitch: hold.pitch - 0.5, roll: 0.5 }, armO: { ...REST_ARM, pitch: -0.4, roll: 0.55 }, legL: { pitch: 0.3, knee: 0.2 }, legR: { pitch: -0.15, knee: 0.3 } }];
    case 'guard': return [{ ...base, bob: -1.6, lean: 0.12, armW: w === 'liuto' || w === 'arco' || w === 'lanterna' ? { ...hold, pitch: hold.pitch + 0.4 } : { pitch: 1.0, roll: 0.1, inward: 0.45, elbow: 1.2, wrist: 0.95 }, armO: { pitch: 1.0, roll: 0.1, inward: 0.5, elbow: 1.3 }, legL: { pitch: 0.45, knee: 0.8 }, legR: { pitch: -0.25, knee: 0.6 } }];
    case 'ko': return [{ ...base, rootPitch: -1.48, rootY: 2.4, headPitch: 0.2, armW: { ...hold, pitch: 2.6, roll: 0.6, elbow: 0.2 }, armO: { pitch: 2.8, roll: 0.5, elbow: 0.2 }, legL: { pitch: 0.15, knee: 0.4 }, legR: { pitch: 0.05, knee: 0.1 } }];
    case 'cheer': return [0, 1].map((k) => ({ ...base, bob: k ? 2.2 : 0, headPitch: -0.15,
      armW: w === 'liuto' ? hold : { pitch: 2.95, roll: 0.25, elbow: 0.1, wrist: 0.05 }, armO: { pitch: 2.75 + k * 0.15, roll: 0.35, elbow: 0.2 },
      legL: { pitch: k ? 0.2 : 0, knee: k ? 0.4 : 0 }, legR: { pitch: k ? -0.1 : 0, knee: k ? 0.4 : 0 } }));
    default: return [base, { ...base, bob: -0.5, armO: { ...other, pitch: (other.pitch || 0) + 0.04 } }];
  }
}
// istanti dei fotogrammi chiave per le animazioni a tempo (come i keys di battle2d)
export const HERO_KEYS = { attack: { pugnale: [0.18, 0.34, 0.5, 0.66], arco: [0.3, 0.5, 0.62], bastone: [0.38, 0.58], lanterna: [0.35, 0.55], liuto: [0.2, 0.35, 0.5, 0.65], default: [0.32, 0.52, 0.68] }, hurt: [0.25] };
