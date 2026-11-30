// Eroi in proporzioni «chibi» da JRPG 16-bit: testa grande (quasi metà dell'altezza), corpo compatto,
// occhi grandi. Stessa marionetta e stesse articolazioni di rigparts.js, quindi pose, animazioni,
// sprite PNG personalizzati e tutte le scelte d'aspetto (capelli, barba, copricapo, abiti, armi,
// trasformazioni) funzionano come prima. Pezzi disegnati rivolti a sinistra, luce dall'alto a sinistra.
import { part, poly, sell, fold, shade, sleeveColor } from './rigparts.js';

const SKIN_LINE = (skin) => shade(skin, -0.5);

// ---------- testa (24×24, pivot alla base del collo) ----------
// Il disegno parte da y=6: le righe sopra restano per cappelli a punta, aureola e ciuffi.
const NO_HAIR_HEADS = ['cappuccio', 'hoodDark', 'helmFull', 'lanternHead', 'veil'];
function drawHead(s) {
  return part(24, 28, [12, 27], (p) => {
    p.oy = 6;
    const skin = s.skin, hair = s.hair || '#2a2228';
    const hl = shade(hair, 0.3), hd = shade(hair, -0.3);
    const covered = NO_HAIR_HEADS.includes(s.head);
    const capped = covered || s.head === 'elmo';
    // capelli dietro la testa
    if (!covered && s.hairStyle === 'lunghi') { poly(p, hd, [[12, 4], [21, 6], [23, 20], [19, 21], [14, 19]]); for (const x of [16, 19]) p.l(shade(hair, -0.45), x, 9, x + 1, 19); }
    if (!covered && s.hairStyle === 'ricci') sell(p, hd, 17, 11, 6, 7);
    if (!covered && s.hairStyle === 'chignon') { sell(p, hair, 20, 4, 3, 3); p.r(hl, 19, 3, 2, 1); p.r(s.trim || '#c9a24a', 18, 6, 2, 1); }
    // collo
    poly(p, shade(skin, -0.28), [[9, 16], [14, 16], [14, 21], [10, 21]]);
    // viso a tre quarti verso sinistra: guancia piena, mento piccolo
    poly(p, skin, [[4, 5], [8, 2], [16, 2], [20, 6], [20, 12], [17, 16], [12, 18], [7, 18], [4, 15], [3, 10]]);
    poly(p, shade(skin, -0.15), [[16, 3], [20, 6], [20, 12], [17, 16], [13, 17], [16, 11]]);
    p.r(shade(skin, 0.14), 5, 7, 3, 2); // luce sulla fronte
    p.r(skin, 2, 11, 1, 2); p.r(shade(skin, -0.25), 2, 13, 1, 1); // naso
    p.r(shade(skin, -0.2), 15, 9, 2, 3); p.r(shade(skin, -0.4), 16, 10, 1, 1); // orecchio
    p.r(shade(skin, -0.25), 7, 18, 5, 1); // ombra sotto il mento
    // occhi grandi: quello vicino intero, quello lontano di scorcio
    const eye = s.eyes || '#1a1418';
    p.r('#f4ece4', 4, 9, 3, 4); p.r(eye, 4, 9, 2, 4); p.r(shade(eye, -0.45), 4, 9, 2, 1); p.r('#ffffff', 5, 10, 1, 1);
    p.r('#f4ece4', 10, 9, 2, 4); p.r(eye, 10, 9, 1, 4); p.r(shade(eye, -0.45), 10, 9, 2, 1); p.r('#ffffff', 10, 10, 1, 1);
    p.r(SKIN_LINE(skin), 3, 8, 4, 1); p.r(SKIN_LINE(skin), 9, 8, 3, 1); // palpebre
    p.r(shade('#e87070', 0.25), 5, 14, 2, 1); p.r(shade('#e87070', 0.25), 11, 14, 1, 1); // guance rosate
    p.r(SKIN_LINE(skin), 5, 16, 2, 1); // bocca
    if (s.tf?.includes('scar')) { p.l('#9a2a2a', 7, 4, 10, 13); p.l(shade(skin, 0.25), 8, 4, 11, 13); }
    if (s.tf?.includes('saltSkin')) { p.r('#ffffff', 17, 13, 1, 1); p.r('#e8f4ff', 13, 15, 1, 1); }
    // barba
    if (s.beard === 'corta' || s.beard === 'lunga') {
      const L = s.beard === 'lunga' ? 22 : 19;
      poly(p, hair, [[3, 13], [15, 13], [15, 16], [11, L], [6, L], [3, 16]]);
      for (const x of [6, 9, 12]) p.l(hd, x, 15, x - 1, L - 1);
      p.r(hl, 4, 13, 4, 1); p.r(SKIN_LINE(skin), 5, 15, 3, 1);
    }
    if (s.beard === 'baffi') { poly(p, hair, [[1, 14], [8, 14], [8, 16], [2, 16]]); p.r(hl, 3, 14, 3, 1); }
    if (s.beard === 'pizzetto') { poly(p, hair, [[4, 17], [9, 17], [8, 21], [5, 21]]); p.l(hd, 6, 18, 6, 20); }
    // capelli sopra
    if (!capped) {
      if (s.hairStyle === 'rasati') { poly(p, shade(hair, 0.05), [[3, 6], [7, 2], [16, 1], [21, 5], [21, 9], [18, 8], [4, 7]]); p.r(hl, 8, 2, 5, 1); }
      else if (s.hairStyle === 'cresta') {
        poly(p, hd, [[3, 6], [7, 2], [16, 1], [21, 5], [21, 9], [4, 7]]);
        poly(p, hair, [[6, 4], [7, -2], [10, 1], [12, -2], [14, 1], [17, -1], [18, 3], [20, 6], [6, 5]]);
        p.r(hl, 7, -1, 2, 2); p.r(hl, 12, -1, 1, 2); p.r(hl, 16, 0, 1, 2);
      } else if (s.hairStyle === 'ricci') {
        for (const [x, y, r] of [[5, 3, 3], [10, 1, 3], [15, 2, 3], [19, 6, 3], [3, 8, 2], [20, 11, 2], [12, 4, 2]]) { sell(p, hair, x, y, r, r); p.r(hl, x - 1, y - 1, 1, 1); }
      } else {
        // calotta piena con ciuffi a punta sulla fronte, tipica degli sprite 16-bit
        poly(p, hair, [[2, 9], [2, 4], [6, 0], [12, -1], [18, 0], [22, 4], [22, 13], [19, 15], [18, 8], [15, 5], [13, 8], [11, 5], [9, 8], [7, 5], [5, 9], [3, 11]]);
        poly(p, hd, [[17, 1], [22, 4], [22, 13], [19, 15], [19, 7]]);
        for (const [x0, y0, x1, y1] of [[6, 1, 5, 6], [11, 0, 11, 5], [15, 1, 15, 4]]) p.l(hd, x0, y0, x1, y1);
        p.r(hl, 5, 1, 4, 1); p.r(hl, 4, 2, 2, 1); p.r(hl, 12, 0, 3, 1); p.r(shade(hl, 0.3), 6, 1, 1, 1);
        if (s.hairStyle === 'spettinati') { poly(p, hair, [[3, 3], [0, -1], [7, 1]]); poly(p, hair, [[11, 0], [14, -2], [15, 1]]); poly(p, hair, [[20, 2], [23, -1], [22, 6]]); poly(p, hair, [[2, 9], [0, 13], [4, 10]]); }
        if (s.hairStyle === 'lunghi') poly(p, hair, [[2, 8], [1, 17], [4, 16], [5, 9]]);
        if (s.hairStyle === 'coda' || s.hairStyle === 'treccia') p.r(s.trim || '#c9a24a', 20, 9, 2, 2);
      }
    } else if (!covered && s.head === 'elmo') {
      // frangia che sbuca dall'elmo
      poly(p, hair, [[3, 9], [5, 6], [9, 6], [8, 9], [6, 8], [4, 10]]);
    }
    // copricapi
    const c = s.cloth, t = s.trim;
    switch (s.head) {
      case 'elmo': {
        const st = '#9aa0ac';
        poly(p, st, [[2, 9], [2, 3], [8, -1], [16, -1], [21, 3], [22, 14], [18, 14], [17, 8], [4, 8]]);
        poly(p, shade(st, -0.28), [[16, -1], [21, 3], [22, 14], [18, 14], [18, 5]]);
        p.r('#eef0f4', 5, 1, 5, 1); p.r('#ffffff', 6, 1, 1, 1);
        p.r(t, 2, 7, 16, 2); p.r(shade(t, 0.35), 3, 7, 4, 1);
        p.r(st, 3, 9, 2, 5); p.r(shade(st, 0.3), 3, 9, 1, 4); // paraguance
        p.r(t, 10, -2, 3, 2); p.r(shade(t, 0.3), 10, -2, 1, 1); // cresta
        break;
      }
      case 'cappuccio': case 'hoodDark': {
        poly(p, c, [[1, 15], [1, 5], [7, -1], [16, -1], [22, 4], [23, 21], [15, 21], [17, 10], [13, 7], [6, 8], [4, 14]]);
        poly(p, shade(c, -0.3), [[16, -1], [22, 4], [23, 21], [18, 21], [18, 8]]);
        fold(p, c, 10, 0, 7, 6); p.r(shade(c, 0.22), 4, 1, 5, 1);
        p.r(shade(c, -0.5), 4, 7, 11, 2); // ombra del bordo sul viso
        if (s.head === 'hoodDark') poly(p, '#120c12', [[4, 8], [15, 8], [16, 17], [5, 17]]);
        break;
      }
      case 'cappello': // cappello a punta con la falda larga e la punta piegata
        poly(p, c, [[0, 7], [23, 6], [23, 9], [0, 10]]); p.r(shade(c, -0.35), 0, 9, 23, 1);
        poly(p, c, [[4, 7], [18, 7], [16, 0], [18, -3], [22, -6], [15, -4], [11, -1]]);
        poly(p, shade(c, -0.24), [[15, -1], [18, 7], [15, 7]]); poly(p, shade(c, -0.24), [[18, -3], [22, -6], [17, -2]]);
        fold(p, c, 12, -2, 9, 5); p.r(shade(c, 0.22), 7, 3, 2, 1);
        p.r(t, 4, 5, 14, 2); p.r(shade(t, 0.35), 5, 5, 3, 1);
        break;
      case 'mitra':
        poly(p, c, [[5, 8], [6, 0], [12, -2], [17, 0], [18, 8]]); poly(p, shade(c, -0.22), [[14, -1], [17, 0], [18, 8], [14, 8]]);
        p.r(t, 11, -2, 2, 9); p.r(t, 7, 2, 10, 2); p.r(t, 4, 7, 15, 2); p.r(shade(t, 0.35), 5, 7, 3, 1);
        break;
      case 'piuma': // berretto da cantore con piuma
        poly(p, c, [[1, 8], [3, 3], [11, 0], [19, 2], [22, 6], [21, 9], [2, 9]]); poly(p, shade(c, -0.25), [[17, 1], [22, 6], [21, 9], [17, 9]]);
        p.r(t, 2, 7, 19, 1); p.r(shade(c, 0.22), 6, 2, 4, 1);
        poly(p, '#e3c06b', [[15, 4], [23, -2], [21, 3]]); p.l('#fff2b0', 16, 4, 22, -1);
        break;
      case 'fascia':
        p.r(t, 2, 6, 18, 2); p.r(shade(t, 0.3), 3, 6, 5, 1);
        poly(p, t, [[19, 7], [23, 9], [22, 14], [20, 10]]); poly(p, shade(t, -0.25), [[20, 9], [23, 11], [22, 15], [21, 11]]);
        break;
      case 'corona':
        p.r('#d9a83a', 4, 5, 15, 2); p.r('#f4d47a', 5, 5, 4, 1);
        for (const x of [5, 11, 17]) poly(p, '#d9a83a', [[x - 1, 5], [x, x === 11 ? 0 : 2], [x + 1, 5]]);
        p.r('#8fe3ff', 11, 5, 1, 1);
        break;
      case 'benda': p.l('#2a1a14', 3, 7, 21, 10); poly(p, '#1a1014', [[3, 9], [8, 9], [7, 13], [4, 13]]); p.r('#3a2a24', 4, 9, 2, 1); break;
      case 'fiore': for (const [dx, dy] of [[0, -2], [2, 0], [0, 2], [-2, 0]]) sell(p, '#ff8ab0', 18 + dx, 4 + dy, 1, 1); p.r('#ffe45c', 18, 4, 1, 1); p.r('#5aa040', 20, 7, 2, 1); break;
    }
    p.oy = 0;
    if (s.tf?.includes('halo')) { const y = s.head === 'cappello' || s.head === 'mitra' ? 0 : 3; p.r('#ffe45c', 5, y, 14, 1); p.r('#fff2b0', 8, y, 5, 1); p.r('#c9a24a', 12, y, 1, 1); }
  }, s.key && `${s.key}/head`);
}
// coda e treccia, attaccate dietro la nuca
function drawHairTail(s) {
  return part(8, 15, [4, 1], (p) => {
    const h = s.hair, d = shade(h, -0.28), l = shade(h, 0.28);
    if (s.hairStyle === 'treccia') { for (let i = 0; i < 4; i++) { poly(p, i % 2 ? d : h, [[1, 1 + i * 3], [7, 1 + i * 3], [6, 4 + i * 3], [2, 4 + i * 3]]); p.r(l, 2, 1 + i * 3, 2, 1); } p.r('#c9a24a', 2, 13, 4, 2); }
    else { poly(p, h, [[2, 1], [6, 1], [7, 8], [5, 14], [3, 12], [1, 7]]); p.l(d, 4, 3, 5, 12); p.r(l, 2, 2, 1, 5); }
  }, s.key && `${s.key}/hairTail`);
}

// ---------- busto (18×16, pivot all'anca) ----------
function drawTorso(s) {
  return part(18, 16, [9, 15], (p) => {
    const c = s.cloth, t = s.trim;
    const shape = [[1, 1], [16, 1], [16, 6], [14, 10], [15, 15], [3, 15], [4, 10], [2, 6]];
    const side = [[13, 1], [16, 1], [16, 6], [14, 10], [15, 15], [12, 15]];
    const belt = (y) => { p.r('#4a3424', 3, y, 12, 2); p.r('#6a4a32', 3, y, 12, 1); p.r(t, 7, y, 3, 2); p.r(shade(t, 0.4), 7, y, 1, 1); };
    switch (s.outfit) {
      case 'plate': {
        const st = s.steel || '#9aa0ac';
        poly(p, c, [[4, 10], [14, 10], [15, 15], [3, 15]]); fold(p, c, 7, 11, 6, 14); p.r(t, 3, 14, 12, 1);
        poly(p, st, [[1, 1], [16, 1], [16, 7], [14, 11], [4, 11], [2, 7]]);
        poly(p, shade(st, -0.28), [[12, 1], [16, 1], [16, 7], [14, 11], [12, 11]]);
        poly(p, shade(st, 0.32), [[4, 2], [7, 2], [6, 7], [4, 6]]); p.r('#ffffff', 5, 3, 1, 1);
        p.l(shade(st, -0.38), 9, 2, 9, 10);
        for (const [x, y] of [[3, 2], [14, 2]]) p.r(shade(st, 0.45), x, y, 1, 1);
        if (!s.tf?.includes('emberHeart')) { p.r(t, 6, 4, 3, 3); p.r(shade(t, 0.4), 6, 4, 1, 1); } // stemma
        belt(10);
        break;
      }
      case 'hood': { // cuoio scuro con sciarpa
        poly(p, '#3a3440', shape); poly(p, shade('#3a3440', -0.28), side);
        poly(p, c, [[0, 0], [17, 0], [16, 4], [9, 5], [1, 4]]); p.r(shade(c, 0.22), 2, 1, 5, 1); fold(p, c, 9, 1, 8, 4);
        p.l('#5a4a3a', 3, 4, 14, 12); p.l('#7a6a52', 3, 3, 14, 11);
        p.r('#2a2630', 5, 7, 3, 1);
        belt(11);
        break;
      }
      case 'robe': case 'cleric': {
        poly(p, c, shape); poly(p, shade(c, -0.24), side);
        p.r(shade(c, 0.2), 4, 2, 2, 8);
        fold(p, c, 6, 3, 5, 10); fold(p, c, 12, 3, 13, 10);
        if (s.outfit === 'cleric') { poly(p, t, [[4, 0], [6, 0], [7, 15], [5, 15]]); poly(p, t, [[11, 0], [13, 0], [12, 15], [10, 15]]); p.r(shade(t, 0.35), 5, 1, 1, 8); p.r('#fff2b0', 8, 3, 2, 5); p.r('#fff2b0', 7, 4, 4, 2); }
        else { p.r(t, 8, 0, 2, 15); p.r(shade(t, 0.35), 8, 0, 1, 15); }
        poly(p, shade(c, -0.12), [[1, 1], [6, 1], [4, 4]]);
        belt(11);
        break;
      }
      case 'coat': { // giubba del cantore con camicia e bottoni
        poly(p, c, shape); poly(p, shade(c, -0.24), side);
        poly(p, '#ece4cc', [[6, 0], [11, 0], [10, 9], [7, 9]]); p.r('#c8c0a8', 7, 5, 3, 1); p.r(shade('#ece4cc', -0.2), 10, 1, 1, 8);
        poly(p, c, [[0, 0], [6, 0], [6, 4], [1, 4]]); p.r(shade(c, 0.22), 1, 1, 4, 1);
        p.r(t, 5, 0, 1, 15); for (const y of [3, 7, 11]) { p.r(t, 11, y, 2, 1); p.r(shade(t, 0.4), 11, y, 1, 1); }
        fold(p, c, 4, 10, 3, 14);
        break;
      }
      default: { // tunica da ramingo con colletto e tracolla
        poly(p, c, shape); poly(p, shade(c, -0.24), side);
        poly(p, shade(c, -0.32), [[0, 0], [17, 0], [16, 4], [9, 6], [1, 4]]); p.r(shade(c, -0.1), 2, 1, 5, 1);
        p.l('#6a4a2a', 3, 4, 14, 12); p.l('#8a6a42', 3, 3, 14, 11);
        fold(p, c, 6, 6, 5, 10); belt(11);
      }
    }
    if (s.tf?.includes('emberHeart')) { sell(p, '#ff7a2f', 7, 5, 2, 2); p.r('#ffe45c', 7, 5, 1, 1); }
    if (s.tf?.includes('saltSkin')) { p.r('#ffffff', 4, 8, 1, 1); p.r('#e8f4ff', 13, 4, 1, 1); p.r('#ffffff', 10, 13, 1, 1); }
  }, s.key && `${s.key}/torso`);
}
// veste lunga (sotto il busto, fino alle caviglie)
function drawSkirt(s) {
  return part(20, 13, [10, 1], (p) => {
    const c = s.cloth, H = 12;
    poly(p, c, [[4, 0], [15, 0], [19, H], [14, H - 1], [10, H], [5, H - 1], [0, H]]);
    poly(p, shade(c, -0.26), [[12, 0], [15, 0], [19, H], [14, H - 1]]);
    for (const [x0, x1] of [[7, 5], [10, 10], [13, 15]]) fold(p, c, x0, 2, x1, H - 2);
    p.r(s.trim, 0, H - 1, 20, 2); p.r(shade(s.trim, 0.3), 1, H - 1, 5, 1);
    if (s.outfit === 'cleric') { poly(p, s.trim, [[5, 0], [7, 0], [7, H - 1], [4, H - 1]]); poly(p, s.trim, [[12, 0], [14, 0], [16, H - 1], [13, H - 1]]); }
    else p.r(s.trim, 9, 0, 2, H - 1);
  }, s.key && `${s.key}/skirt`);
}
function drawCloak(s) {
  return part(13, 21, [6, 1], (p) => {
    const c = shade(s.cloth, -0.28);
    poly(p, c, [[2, 0], [10, 0], [12, 12], [13, 20], [9, 18], [5, 20], [0, 19], [1, 9]]);
    poly(p, shade(c, -0.26), [[8, 0], [10, 0], [12, 12], [13, 20], [9, 18]]);
    for (const [x0, x1] of [[4, 3], [7, 7]]) fold(p, c, x0, 2, x1, 18);
    p.r(s.trim, 0, 18, 6, 2); p.r(shade(c, 0.18), 3, 1, 3, 1);
  }, s.key && `${s.key}/cloak`);
}
// ---------- braccia e gambe ----------
function drawArmUpper(s) {
  return part(6, 8, [3, 1], (p) => {
    const c = sleeveColor(s);
    poly(p, c, [[0, 1], [1, 0], [5, 0], [6, 2], [5, 8], [1, 8]]);
    poly(p, shade(c, -0.26), [[4, 0], [6, 2], [5, 8], [4, 8]]); p.r(shade(c, 0.24), 1, 1, 1, 4);
    if (s.outfit === 'plate') { sell(p, shade(c, 0.12), 3, 2, 3, 2); p.r('#ffffff', 2, 1, 1, 1); }
  }, s.key && `${s.key}/armUpper`);
}
function drawArmLower(s) {
  return part(6, 10, [3, 1], (p) => {
    const c = sleeveColor(s), hand = s.tf?.includes('glassArm') ? '#e8ffff' : s.skin;
    poly(p, c, [[1, 0], [5, 0], [5, 5], [1, 5]]); p.r(shade(c, -0.26), 4, 0, 1, 5); p.r(shade(c, 0.22), 1, 1, 1, 3);
    if (s.outfit === 'ranger' || s.outfit === 'hood') { p.r('#5a3a22', 1, 3, 4, 3); p.r('#7a5a3a', 1, 3, 4, 1); }
    else if (s.outfit === 'plate') { p.r(shade(c, 0.3), 1, 4, 4, 1); }
    else p.r(shade(c, -0.12), 1, 5, 4, 1);
    poly(p, hand, [[1, 6], [5, 6], [5, 9], [4, 10], [1, 9]]); p.r(shade(hand, -0.24), 4, 7, 1, 2); p.r(shade(hand, 0.18), 1, 6, 2, 1);
  }, s.key && `${s.key}/armLower`);
}
function drawArmBack(s) {
  return part(6, 14, [3, 1], (p) => {
    const c = shade(sleeveColor(s), -0.3), hand = shade(s.skin, -0.25);
    poly(p, c, [[0, 1], [1, 0], [5, 0], [6, 2], [5, 6], [5, 10], [1, 10], [1, 6]]); p.r(shade(c, -0.2), 4, 2, 1, 8);
    poly(p, hand, [[1, 10], [5, 10], [5, 13], [1, 13]]);
  }, s.key && `${s.key}/armBack`);
}
function drawLeg(s, back) {
  return part(8, 15, [4, 1], (p) => {
    const k = back ? -0.25 : 0;
    const pants = shade(s.outfit === 'plate' ? (s.steel || '#6a6e78') : s.outfit === 'hood' ? '#2a2630' : shade(s.cloth, -0.45), k);
    poly(p, pants, [[1, 0], [7, 0], [6, 6], [6, 9], [2, 9], [1, 5]]);
    poly(p, shade(pants, -0.24), [[5, 0], [7, 0], [6, 6], [6, 9], [5, 9]]); p.r(shade(pants, 0.2), 2, 1, 1, 4);
    if (s.outfit === 'plate') { p.r(shade('#c8cdd6', k), 2, 5, 4, 2); p.r(shade('#eef0f4', k), 2, 5, 2, 1); } // ginocchiera
    const boot = shade(s.outfit === 'plate' ? '#5a5e6a' : '#4a3226', k);
    poly(p, boot, [[1, 8], [6, 8], [7, 13], [6, 14], [0, 14], [0, 11], [1, 10]]);
    p.r(shade(boot, 0.28), 1, 8, 5, 1); p.r(shade(boot, -0.38), 0, 13, 7, 1); p.r(shade('#c9a24a', k), 5, 10, 1, 1);
  }, s.key && `${s.key}/${back ? 'legBack' : 'legFront'}`);
}
function drawQuiver() { return part(6, 12, [3, 1], (p) => { poly(p, '#6a4a2a', [[1, 2], [5, 2], [4, 11], [2, 11]]); p.r('#8a6a42', 2, 3, 1, 7); p.r('#c9a24a', 1, 5, 4, 1); for (const [x, c2] of [[1, '#e8e0c8'], [3, '#d8d0b8']]) p.r(c2, x, 0, 1, 3); p.r('#c94a3a', 2, 0, 1, 1); p.r('#c94a3a', 4, 0, 1, 1); }); }
function drawWings() { return part(18, 20, [2, 5], (p) => { poly(p, '#6a6460', [[1, 5], [17, 0], [15, 8], [13, 19], [6, 12]]); poly(p, '#8a847c', [[3, 6], [14, 2], [12, 8], [10, 15], [6, 10]]); for (const y of [7, 11]) p.l('#5a5450', 3, y, 13, y - 4); p.r('#c8c0b8', 14, 1, 2, 1); }); }

// ---------- armi: aspetto per livello (1 ferro arrugginito … 4 reliquia) ed elemento ----------
const EL_GLOW = { fuoco: '#ff7a2f', gelo: '#7fd4ff', fulmine: '#ffe45c', luce: '#fff2b0', ombra: '#a77bff' };
function tierLook(s) {
  const t = Math.max(1, Math.min(4, s.wtier || 1));
  const el = EL_GLOW[s.wel];
  return {
    t,
    steel: ['#a6a29c', '#c8ccd4', '#b4c4e4', '#f4ecd0'][t - 1],
    edge: ['#d4d0ca', '#f4f6fa', '#e8f0ff', '#ffffff'][t - 1],
    guard: ['#6a6e78', '#c9a24a', '#d8dce8', '#ffd85a'][t - 1],
    gem: el || ['#6a4a3a', '#8a1e2b', '#3a7ad8', '#ffe45c'][t - 1],
    wood: ['#7a5a3a', '#8a6a42', '#4a3a5a', '#e8d8b0'][t - 1],
    orb: el || ['#8fe3ff', '#9fe8ff', '#ff9aff', '#ffe45c'][t - 1],
  };
}
function drawWeapon(type, s) {
  const T = tierLook(s);
  const leather = '#4a3424';
  const k = `${s.key}/weapon`;
  const grip = (p, x, y, w, h) => { p.r(leather, x, y, w, h); for (let i = y; i < y + h; i += 2) p.r(shade(leather, 0.3), x, i, w, 1); };
  const blade = (p, x, y, w, len) => {
    poly(p, T.steel, [[x, y], [x + w, y], [x + w, y + len - 2], [x + w / 2, y + len], [x, y + len - 2]]);
    p.r(T.edge, x, y, 1, len - 2); p.r(shade(T.steel, -0.32), x + w - 1, y, 1, len - 2);
    if (T.t >= 3) p.r(T.gem, x + Math.floor(w / 2), y + 2, 1, len - 6); // scanalatura incantata
    else if (T.t === 1) for (const yy of [y + 3, y + 7]) p.r('#7a5a40', x + 1, yy, 1, 1); // ruggine
  };
  switch (type) {
    case 'pugnale': return part(5, 14, [2, 3], (p) => {
      grip(p, 1, 0, 3, 4); p.r(T.guard, 0, 4, 5, 1); p.r(shade(T.guard, 0.4), 0, 4, 2, 1);
      blade(p, 1, 5, 3, 7 + T.t);
    }, k);
    case 'mazza': return part(10, 19, [5, 3], (p) => {
      grip(p, 4, 0, 2, 6); p.r(T.wood, 4, 6, 2, 6); p.r(shade(T.wood, 0.25), 4, 6, 1, 6);
      sell(p, shade(T.steel, -0.15), 5, 14, 4, 4); p.r(T.edge, 3, 12, 2, 1);
      for (const [x, y] of [[0, 14], [9, 14], [5, 18], [5, 10]]) p.r(shade(T.steel, -0.4), x, y, 1, 1);
      if (T.t >= 2) { p.r(T.guard, 3, 11, 4, 1); p.r(T.gem, 5, 14, 1, 1); }
    }, k);
    case 'bastone': return part(9, 31, [4, 9], (p) => {
      for (let y = 0; y < 23; y++) p.r(y % 4 < 2 ? T.wood : shade(T.wood, -0.22), 3, y, 3, 1);
      p.r(shade(T.wood, 0.3), 3, 0, 1, 23);
      poly(p, T.guard, [[1, 21], [8, 21], [7, 24], [2, 24]]); p.l(T.guard, 2, 24, 1, 28); p.l(T.guard, 7, 24, 8, 28);
      poly(p, T.orb, [[4, 23], [8, 27], [4, 31], [0, 27]]); poly(p, shade(T.orb, 0.45), [[4, 24], [6, 27], [4, 29], [2, 27]]); p.r('#ffffff', 3, 25, 1, 2);
    }, k);
    case 'lanterna': return part(9, 16, [4, 1], (p) => {
      p.l('#3a3036', 4, 0, 4, 3); poly(p, T.guard, [[1, 3], [8, 3], [9, 5], [0, 5]]); p.r(shade(T.guard, 0.4), 2, 3, 3, 1);
      p.r(shade(T.guard, -0.25), 0, 5, 9, 8); const g = s.glow || '#fff2b0';
      p.r(g, 1, 6, 3, 6); p.r(g, 5, 6, 3, 6); p.r(shade(g, 0.5), 2, 8, 2, 2); p.r('#ffffff', 2, 8, 1, 1);
      p.r(T.guard, 0, 13, 9, 2); p.r(shade(T.guard, 0.35), 1, 13, 3, 1);
    }, k);
    case 'liuto': return part(10, 21, [5, 6], (p) => {
      p.r('#3a2410', 4, 0, 2, 10); p.r('#e8d8b0', 3, 0, 4, 2); for (const y of [3, 6]) p.r(T.guard, 4, y, 2, 1);
      sell(p, T.t >= 3 ? '#7a3a5a' : '#a0682f', 5, 15, 5, 5); p.l(shade('#a0682f', -0.2), 3, 12, 3, 19); p.l(shade('#a0682f', -0.2), 7, 12, 7, 19);
      sell(p, '#1a0e08', 5, 14, 1, 1); p.l('#f0e8d0', 5, 2, 5, 19); p.r(shade('#a0682f', 0.4), 2, 12, 2, 2);
      if (T.t >= 2) p.r(T.guard, 3, 19, 4, 1);
    }, k);
    case 'arco': case 'arcoTeso': {
      const tense = type === 'arcoTeso';
      return part(tense ? 12 : 9, 27, [4, 13], (p) => {
        const w = T.wood, wl = shade(w, 0.25), wd = shade(w, -0.25);
        p.l(w, 7, 0, 3, 4); p.l(w, 3, 4, 1, 12); p.l(w, 1, 15, 3, 22); p.l(w, 3, 22, 7, 26);
        p.l(wl, 6, 0, 2, 4); p.l(wl, 2, 4, 0, 12); p.l(wd, 2, 15, 4, 22);
        p.r(leather, 0, 12, 3, 3); p.r(T.guard, 0, 11, 3, 1); p.r(T.guard, 0, 15, 3, 1);
        if (T.t >= 3) { p.r(T.gem, 7, 0, 1, 1); p.r(T.gem, 7, 26, 1, 1); }
        if (tense) { p.l('#e8e0c8', 7, 1, 11, 13); p.l('#e8e0c8', 11, 13, 7, 25); p.r(T.steel, 0, 13, 11, 1); p.r(T.edge, 0, 13, 2, 1); poly(p, '#c94a3a', [[9, 11], [11, 13], [9, 15]]); }
        else p.l('#e8e0c8', 7, 1, 7, 25);
      }, tense ? `${s.key}/weaponTense` : k);
    }
    default: return part(7, 26, [3, 4], (p) => { // spada
      sell(p, T.guard, 3, 1, 1, 1); p.r(T.gem, 3, 1, 1, 1);
      grip(p, 2, 2, 3, 4);
      poly(p, T.guard, [[0, 6], [7, 6], [6, 8], [1, 8]]); p.r(shade(T.guard, 0.4), 1, 6, 2, 1);
      if (T.t >= 3) { p.r(T.guard, 0, 5, 1, 1); p.r(T.guard, 6, 5, 1, 1); } // elsa a croce
      blade(p, 2, 8, 3, 13 + T.t);
    }, k);
  }
}

// ---------- montaggio: articolazioni in pixel, y verso l'alto, origine ai piedi ----------
export function chibiDef(s) {
  const robe = s.outfit === 'robe' || s.outfit === 'cleric';
  const hipY = 13;
  const parts = [
    { name: 'hips', parent: null, at: [0, hipY], z: 0 },
    { name: 'legB', parent: 'hips', at: [2, 0], z: -2, ...drawLeg(s, true) },
    { name: 'legF', parent: 'hips', at: [-2, 0], z: -1, ...drawLeg(s, false) },
    { name: 'torso', parent: 'hips', at: [0, 0], z: 0, ...drawTorso(s) },
  ];
  if (robe) parts.push({ name: 'skirt', parent: 'hips', at: [0, 1], z: 0.5, ...drawSkirt(s) });
  if (s.cloak) parts.push({ name: 'cloak', parent: 'torso', at: [3, 13], z: -3, ...drawCloak(s) });
  if (s.quiver) parts.push({ name: 'quiver', parent: 'torso', at: [4, 13], z: -3.5, ...drawQuiver() });
  if (s.tf?.includes('ashWings')) parts.push({ name: 'wings', parent: 'torso', at: [4, 12], z: -4.5, ...drawWings() });
  parts.push({ name: 'armB', parent: 'torso', at: [4, 13], z: -4, ...drawArmBack(s) });
  parts.push({ name: 'head', parent: 'torso', at: [0, 14], z: 2, ...drawHead(s) });
  if (['coda', 'treccia'].includes(s.hairStyle) && !NO_HAIR_HEADS.includes(s.head)) {
    parts.push({ name: 'tail', parent: 'head', at: [9, 12], z: -2.5, ...drawHairTail(s) });
  }
  parts.push({ name: 'armU', parent: 'torso', at: [-4, 13], z: 3, ...drawArmUpper(s) });
  parts.push({ name: 'armL', parent: 'armU', at: [0, -6], z: 3.2, ...drawArmLower(s) });
  parts.push({ name: 'weapon', parent: 'armL', at: [0, -7], z: 2.9, ...drawWeapon(s.weapon, s) });
  const def = { family: 'humanoid', chibi: true, fig: true, pix: s, spec: s, weapon: s.weapon, parts, height: hipY + 38, neckY: hipY + 14, headW: 24, koDy: -6, glow: s.glow, key: s.key };
  if (s.weapon === 'arco') def.alt = { weapon: drawWeapon('arcoTeso', s) };
  return def;
}
