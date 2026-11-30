// Modalità Master: mazzo pesato, mano, Trame e carte giocate (server autoritativo)
import crypto from 'node:crypto';
import { startCombat } from './combat.js';
import { EVENTS } from '../shared/data/events.js';
import { ENEMIES, ENCOUNTERS } from '../shared/data/enemies.js';
import { BIOMES, ACTS } from '../shared/data/mythic.js';
import { MASTER, CARD_TYPES, REST_EVENTS, COMBAT_CARDS, TERRAIN_CARDS, MASTER_BIOMES, MISHAPS, CHECK_OUTCOMES, encounterRating, stanceOf, isGift, isHarm, STANCES } from '../shared/data/master.js';
import { ITEMS, AFFIXES } from '../shared/data/items.js';
import { heroDerived, hkey, hexDist, checkBonus, STAT_NAMES } from '../shared/rules.js';

export const isMaster = (g, player) => !!player && g.s.master?.pid === player.id;

// ---------------- contesto: da cosa dipendono i pesi ----------------
export function deckContext(g) {
  const s = g.s;
  const alive = g.aliveHeroes();
  const hero = g.activeHero() || alive[0] || s.heroes[0];
  const pos = hero?.pos || s.party;
  const tile = pos && s.map?.tiles[hkey(pos.q, pos.r)];
  const hp = alive.length ? alive.reduce((a, h) => a + h.hp / Math.max(1, heroDerived(h, s).maxHp), 0) / alive.length : 0;
  return { act: s.act || 1, threat: s.threat || 0, biome: tile?.b || 'prato', hp, rations: s.rations ?? 0, fallen: s.heroes.length - alive.length, gifts: stanceOf(s).gifts };
}

// pesi dei quattro mazzi (vedi la scheda tecnica)
export function typeWeights(ctx) {
  const hpF = ctx.hp >= 0.7 ? 1.3 : ctx.hp >= 0.4 ? 1 : 0.4;
  return {
    evento: CARD_TYPES.evento.w,
    combattimento: CARD_TYPES.combattimento.w * hpF * (1 + ctx.threat / 100),
    terreno: CARD_TYPES.terreno.w * (ctx.threat > 50 ? 1.5 : 1),
    imprevisto: CARD_TYPES.imprevisto.w * (ctx.hp < 0.4 || ctx.rations < 3 || ctx.fallen ? 1.5 : 1),
  };
}

const uid = () => crypto.randomBytes(4).toString('hex');
const short = (t, n = 120) => (t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t);

function drawEvent(g, ctx, hand) {
  const inHand = new Set(hand.filter((c) => c.type === 'evento').map((c) => c.event));
  // l'Avversario non ha scene di riposo nel mazzo
  const pool = Object.entries(EVENTS).filter(([id, e]) => !e.special && !inHand.has(id) && (e.acts || [1, 2, 3]).includes(ctx.act) && (ctx.gifts || !REST_EVENTS.includes(id)))
    .map(([id, e]) => {
      let w = 1;
      if (e.biomes?.includes(ctx.biome)) w *= 2;
      if (REST_EVENTS.includes(id) && ctx.hp < 0.5) w *= 3;
      return [id, w];
    });
  if (!pool.length) return null;
  const id = g.rng.weighted(pool);
  const e = EVENTS[id];
  return { type: 'evento', key: 'evento', event: id, name: e.title, cost: 2, desc: short(e.text), rest: REST_EVENTS.includes(id) };
}

function drawCombat(g, ctx) {
  const key = g.rng.weighted([['agguato', 3], ['pattuglia', 2], ['elite', (ctx.hp >= 0.7 ? 2 : 0.5) * (ctx.act >= 2 ? 1.5 : 1)]]);
  const def = COMBAT_CARDS[key];
  const card = { type: 'combattimento', key, name: def.name, cost: def.cost, desc: def.desc };
  if (key === 'pattuglia') {
    const table = ENCOUNTERS[ctx.act] || ENCOUNTERS[1];
    const pool = table[ctx.biome] || table.default;
    const n = Math.max(2, Math.min(4, g.aliveHeroes().length + g.rng.int(0, 1)));
    card.enemies = Array.from({ length: n }, () => g.rng.pick(pool));
    card.desc = 'Nemici: ' + card.enemies.map((e) => ENEMIES[e].name).join(', ') + '.';
  }
  return card;
}

function drawTerrain(g, ctx) {
  const key = g.rng.weighted([['muta', 3], ['frana', 1 + ctx.threat / 50]]);
  const def = TERRAIN_CARDS[key];
  const actB = ACTS[ctx.act]?.biomes || [];
  const biome = g.rng.weighted(MASTER_BIOMES.map((b) => [b, 0.5 + 2 * actB.filter((x) => x === b).length + (b === 'cenere' ? ctx.threat / 20 : 0)]));
  return { type: 'terreno', key, biome, radius: def.radius, name: `${def.name}: ${BIOMES[biome].name}`, cost: def.cost, desc: def.desc + ' In battaglia cambia lo sfondo.' };
}

function drawMishap(g, ctx) {
  // l'Avversario pesca solo sventure; l'Alleato pende verso i doni
  const pool = Object.entries(MISHAPS).filter(([, m]) => ctx.gifts || !m.good).map(([id, m]) => {
    let w = ctx.gifts ? (m.good ? 2 : 0.5) : 1;
    if (m.good) {
      if (m.rest && ctx.hp < 0.5) w *= 3;
      if (m.food && ctx.rations < 3) w *= 3;
    } else {
      w *= 1 + ctx.threat / 50;
      if (ctx.hp < 0.35 && m.fx?.some(([t, v]) => t === 'hp' && v < 0)) w *= 0.3;
    }
    return [id, w];
  });
  const key = g.rng.weighted(pool);
  const m = MISHAPS[key];
  return { type: 'imprevisto', key, name: m.name, cost: m.cost, desc: m.text, good: !!m.good, rest: !!m.rest };
}

export function drawCard(g, type) {
  const s = g.s, ctx = deckContext(g);
  type ||= g.rng.weighted(Object.entries(typeWeights(ctx)));
  const card = type === 'evento' ? drawEvent(g, ctx, s.master.hand) : type === 'combattimento' ? drawCombat(g, ctx) : type === 'terreno' ? drawTerrain(g, ctx) : drawMishap(g, ctx);
  return { uid: uid(), ...(card || drawMishap(g, ctx)) };
}

export function drawUp(g, max = MASTER.handMax) {
  const m = g.s.master;
  let n = 0;
  while (m.hand.length < max) { m.hand.push(drawCard(g)); n++; }
  return n;
}

// inizio della campagna: il Master prende posto al tavolo
export function masterSetup(g) {
  const s = g.s;
  Object.assign(s.master, { hand: [], trame: MASTER.trameStart, combatsToday: 0, played: 0, lastPlay: null, seq: 0 });
  drawUp(g, MASTER.drawStart);
  g.log(`🎭 ${s.master.name} siede al tavolo come Master: ${s.master.hand.length} carte in mano, ${s.master.trame} Trame.`, 'master');
}

// a ogni alba: Trame e pesca fino alla mano massima
export function masterDawn(g) {
  const m = g.s.master;
  if (!m?.hand) return;
  m.trame = Math.min(MASTER.trameMax, m.trame + MASTER.trameDay);
  m.combatsToday = 0;
  m.giftsToday = 0;
  const n = drawUp(g);
  g.log(`🎭 All'alba il Master pesca ${n} ${n === 1 ? 'carta' : 'carte'} (Trame: ${m.trame}).`, 'master');
}

function cue(g, card, text, target) {
  const m = g.s.master;
  m.played++;
  m.lastPlay = { seq: ++m.seq, type: card.type, name: card.name, text, target: target || null, icon: CARD_TYPES[card.type].icon };
  g.log(`🎭 Il Master gioca «${card.name}»${target ? ` su ${target}` : ''}.`, 'master');
}

// ---------------- il lato del Master: pietà, doni, taglia ----------------
// Regola della pietà (Avversario): con il gruppo allo stremo niente battaglie né ferite
export function mercy(g) {
  const st = stanceOf(g.s);
  return st.mercyHp > 0 && g.aliveHeroes().length > 0 && deckContext(g).hp < st.mercyHp;
}
const mercyMsg = (g) => `Regola della pietà: il gruppo è allo stremo (PV medi ${Math.round(deckContext(g).hp * 100)}%, sotto il ${Math.round(stanceOf(g.s).mercyHp * 100)}%). Lascialo respirare.`;
// controlla che la carta sia ammessa dal lato del Master (prima di pagarla)
function checkStance(g, card, custom) {
  const s = g.s, m = s.master, st = stanceOf(s);
  if (isHarm(card) && mercy(g)) throw mercyMsg(g);
  if (isGift(card)) {
    if (!st.gifts) throw 'Un Master avversario non fa doni';
    if ((m.giftsToday || 0) >= st.giftsPerDay) throw `Al massimo ${st.giftsPerDay} doni al giorno`;
  }
  if (custom?.diff?.id === 'mortale') {
    if (!st.mortalPerAct) throw `Da ${st.name} non si compongono incontri «Mortale»`;
    if ((m.mortal?.[s.act] || 0) >= st.mortalPerAct) throw 'Un solo incontro «Mortale» per atto';
  }
}
// il prezzo di un dono dell'Alleato: la Cenere Marea avanza
function payGift(g, trame) {
  const s = g.s, m = s.master, st = stanceOf(s);
  if (!st.gifts) return;
  m.giftsToday = (m.giftsToday || 0) + 1;
  const inc = Math.max(1, trame) * st.giftThreat;
  s.threat = Math.min(100, (s.threat || 0) + inc);
  g.log(`🤝 Ogni dono ha un prezzo: la Cenere Marea avanza (+${inc}%).`, 'threat');
}
// opzioni di battaglia per i combattimenti scatenati dal Master
const combatOpts = (g, card) => ({ ambush: card.key === 'agguato', bounty: stanceOf(g.s).bounty, master: true });

function targetHero(g, heroId) {
  const h = heroId ? g.hero(heroId) : g.activeHero();
  if (!h || !h.alive || !h.pos) throw 'Scegli un eroe in vita';
  return h;
}

// ---------------- il turno del Master ----------------
// sulla mappa il Master gioca solo nel suo turno: dopo ogni eroe (una carta) e all'alba (Terreno e Imprevisti, quante ne vuole)
export function masterCanAct(g) {
  const m = g.s.master;
  return !!(m?.pid && g.players[m.pid]?.connected && m.hand?.some((c) => c.cost <= m.trame && !(c.type === 'combattimento' && m.combatsToday >= MASTER.combatPerDay)));
}
function requireTurn(g, card) {
  const s = g.s, t = s.travel;
  if (s.phase !== 'map') throw card.type === 'terreno' ? 'Il terreno si cambia sulla mappa o durante una battaglia' : 'Le carte si giocano durante il viaggio, sulla mappa';
  if (t?.stage !== 'master' && t?.stage !== 'dawn') throw 'Aspetta il tuo turno: il Master gioca dopo ogni eroe e all\'alba';
  if (t.stage === 'master' && t.masterUsed) throw 'Una sola carta per turno';
  return t.stage;
}

export function masterPlay(g, player, a) {
  const s = g.s, m = s.master;
  if (!isMaster(g, player)) throw 'Solo il Master gioca le carte';
  if (!m?.hand) throw 'La partita non è ancora iniziata';
  const card = m.hand.find((c) => c.uid === a.uid);
  if (!card) throw 'Carta non in mano';
  // costruttore di incontri: il Master compone i nemici, il costo dipende dalla difficoltà
  let custom = null;
  if (card.type === 'combattimento' && Array.isArray(a.enemies) && a.enemies.length) {
    const pool = encounterPool(s.act);
    if (a.enemies.some((id) => !pool.includes(id))) throw 'Nemico non disponibile in questo atto';
    custom = encounterRating(g.aliveHeroes().map((h) => h.level), s.act, a.enemies.map((id) => ENEMIES[id].xp));
    if (!custom.allowed) throw 'Incontro troppo letale (oltre «Mortale») o troppi nemici';
    custom.enemies = a.enemies.slice();
  }
  const cost = custom ? custom.cost : card.cost;
  if (m.trame < cost) throw `Servono ${cost} Trame (ne hai ${m.trame})`;
  checkStance(g, card, custom);
  const inCombat = s.phase === 'combat' && s.combat?.phase === 'fight';
  let stage = null;
  if (card.type === 'terreno' && inCombat) {
    s.combat.bg = card.biome;
    cue(g, card, `Il campo di battaglia si trasforma: ${BIOMES[card.biome].name}.`);
  } else {
    stage = requireTurn(g, card);
    if (stage === 'dawn' && card.type !== 'terreno' && card.type !== 'imprevisto') throw 'All\'alba si giocano Terreno e Imprevisti, oppure si prepara una trappola';
    switch (card.type) {
      case 'evento': {
        const h = targetHero(g, a.heroId);
        s.party = { ...h.pos };
        cue(g, card, `Un evento attende ${h.name}: «${card.name}».`, h.name);
        g.startEvent(card.event, null, h);
        break;
      }
      case 'combattimento': {
        if (m.combatsToday >= MASTER.combatPerDay) throw `Al massimo ${MASTER.combatPerDay} combattimento proposto per giornata`;
        const h = targetHero(g, a.heroId);
        s.party = { ...h.pos };
        cue(g, card, `Il Master scatena una battaglia contro ${h.name}!`, h.name);
        s.afterCombat = 'map';
        const spec = custom ? custom.enemies : card.key === 'pattuglia' ? card.enemies : COMBAT_CARDS[card.key].spec;
        if (custom) g.log(`🎭 Incontro composto dal Master: difficoltà ${custom.diff.name}.`, 'master');
        // come ogni battaglia, accorrono i compagni entro 3 caselle; l'Agguato dà ai nemici la prima mossa
        startCombat(g, spec, combatOpts(g, card));
        if (a.bg && BIOMES[a.bg] && !BIOMES[a.bg].water) s.combat.bg = a.bg;
        m.combatsToday++;
        if (custom?.diff?.id === 'mortale') { m.mortal ||= {}; m.mortal[s.act] = (m.mortal[s.act] || 0) + 1; }
        break;
      }
      case 'terreno': {
        const center = s.map.tiles[hkey(a.q, a.r)];
        if (!center) throw 'Scegli una casella sulla mappa';
        const bd = BIOMES[card.biome];
        let n = 0;
        for (const t of Object.values(s.map.tiles)) {
          if (hexDist(t, center) > card.radius) continue;
          t.b = card.biome;
          // altezza nuova, ripetibile: dipende dal seme della casella
          t.h = +(bd.h[0] + (bd.h[1] - bd.h[0]) * ((t.dec % 97) / 96)).toFixed(2);
          n++;
        }
        s.map.v++;
        cue(g, card, `${n === 1 ? 'Una casella diventa' : `${n} caselle diventano`}: ${bd.name}.`);
        break;
      }
      case 'imprevisto': {
        const def = MISHAPS[card.key];
        if (def.special === 'steps') {
          // vale sul prossimo turno dell'eroe scelto (anche il giorno dopo)
          const h = targetHero(g, a.heroId);
          s.stepMods ||= {};
          s.stepMods[h.id] = (s.stepMods[h.id] || 0) + def.v;
          cue(g, card, def.text.replace('l\'eroe scelto', h.name), h.name);
          break;
        }
        const h = g.activeHero();
        cue(g, card, def.text, null);
        if (def.fx) g.applyFx(def.fx, h);
        break;
      }
    }
  }
  m.trame -= cost;
  m.hand = m.hand.filter((c) => c !== card);
  if (isGift(card)) payGift(g, cost);
  if (stage === 'master') s.travel.masterUsed = true;
}
export const encounterPool = (act) => Object.entries(ENEMIES).filter(([, d]) => d.act === act && !d.boss && !d.tutorial).map(([id]) => id);

// trappola: una carta Evento o Combattimento preparata su una casella; scatta quando un eroe ci entra
export function masterArm(g, player, a) {
  const s = g.s, m = s.master;
  if (!isMaster(g, player)) throw 'Solo il Master prepara trappole';
  const card = m?.hand?.find((c) => c.uid === a.uid);
  if (!card) throw 'Carta non in mano';
  if (card.type !== 'evento' && card.type !== 'combattimento') throw 'Si preparano solo carte Evento o Combattimento';
  const stage = requireTurn(g, card);
  if (m.trame < card.cost) throw `Servono ${card.cost} Trame (ne hai ${m.trame})`;
  if (isGift(card)) checkStance(g, card);
  m.armed ||= [];
  if (m.armed.length >= MASTER.armedMax) throw `Al massimo ${MASTER.armedMax} trappole sulla mappa`;
  const tile = s.map.tiles[hkey(a.q, a.r)];
  if (!tile) throw 'Scegli una casella sulla mappa';
  if (BIOMES[tile.b].blocked) throw 'Nessuno passa di lì';
  if (tile.poi) throw 'Sui luoghi non si preparano trappole';
  if (m.armed.some((x) => x.q === a.q && x.r === a.r)) throw 'C\'è già una trappola qui';
  if (s.heroes.some((h) => h.pos?.q === a.q && h.pos?.r === a.r)) throw 'Un eroe è già su quella casella';
  m.trame -= card.cost;
  m.hand = m.hand.filter((c) => c !== card);
  if (isGift(card)) payGift(g, card.cost);
  const hint = String(a.hint || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  m.armed.push({ card, q: a.q, r: a.r, bg: a.bg && BIOMES[a.bg] && !BIOMES[a.bg].water ? a.bg : null, hint: hint || null });
  // ai giocatori non si dice né cosa né dove
  m.played++;
  m.lastPlay = { seq: ++m.seq, type: 'trappola', name: 'Qualcosa si muove nell\'ombra', text: 'Il Master ha preparato una trappola da qualche parte sulla mappa.', target: null, icon: CARD_TYPES.trappola.icon };
  g.log('🎭 Il Master prepara qualcosa nell\'ombra...', 'master');
  if (stage === 'master') s.travel.masterUsed = true;
}

// chiamata da move(): l'eroe entra nella casella di una trappola. true = il movimento si ferma
export function triggerTrap(g, h, q, r) {
  const s = g.s, m = s.master;
  const i = m?.armed?.findIndex((x) => x.q === q && x.r === r) ?? -1;
  if (i < 0) return false;
  const card = m.armed[i].card;
  // Regola della pietà: la trappola resta muta finché il gruppo è allo stremo
  if (isHarm(card) && mercy(g)) return false;
  const [trap] = m.armed.splice(i, 1);
  s.party = { ...h.pos };
  m.played++;
  m.lastPlay = { seq: ++m.seq, type: card.type, name: card.name, text: `Una trappola del Master scatta su ${h.name}!`, target: h.name, icon: CARD_TYPES.trappola.icon };
  g.log(`🕸 Una trappola del Master scatta su ${h.name}: «${card.name}»!`, 'master');
  if (card.type === 'evento') g.startEvent(card.event, null, h);
  else {
    s.afterCombat = 'map';
    startCombat(g, card.key === 'pattuglia' ? card.enemies : COMBAT_CARDS[card.key].spec, combatOpts(g, card));
    if (trap.bg) s.combat.bg = trap.bg;
  }
  return true;
}

// il lato del Master si sceglie nella lobby (il Master o l'host)
export function masterStance(g, player, a) {
  const s = g.s;
  if (s.goal !== 'master') throw 'Questa partita non ha un Master';
  if (!isMaster(g, player) && !player.isHost) throw 'Lo sceglie il Master (o l’host)';
  if (s.phase !== 'lobby') throw 'Il lato del Master si sceglie prima di iniziare';
  if (!STANCES[a.stance]) throw 'Lato sconosciuto';
  s.masterStance = a.stance;
  g.log(`🎭 Il Master giocherà ${a.stance === 'con' ? 'con il gruppo (Alleato)' : 'contro il gruppo (Avversario)'}.`, 'master');
}

export function masterPass(g, player) {
  const t = g.s.travel;
  if (!isMaster(g, player) && !player.isHost) throw 'Solo il Master';
  if (g.s.phase !== 'map' || (t?.stage !== 'master' && t?.stage !== 'dawn')) throw 'Non è il turno del Master';
  g.log(t.stage === 'dawn' ? '🎭 Il Master dà inizio alla giornata.' : '🎭 Il Master passa.', 'master');
  g.endMasterTurn();
}

// la voce del Master: una frase di narrazione mostrata a tutto il tavolo
export function masterSay(g, player, a) {
  const m = g.s.master;
  if (!isMaster(g, player)) throw 'Solo il Master narra';
  if (g.s.phase === 'lobby') throw 'La storia non è ancora iniziata';
  const text = String(a.text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!text) throw 'Scrivi qualcosa da narrare';
  const as = String(a.as || '').trim().slice(0, 40) || null;
  m.say = { seq: (m.say?.seq || 0) + 1, text, as };
  g.log(as ? `🗣 ${as}: «${text}»` : `🎭 «${text}»`, 'master');
}

export function masterDiscard(g, player, a) {
  const m = g.s.master;
  if (!isMaster(g, player)) throw 'Solo il Master';
  if (!m?.hand?.some((c) => c.uid === a.uid)) throw 'Carta non in mano';
  m.hand = m.hand.filter((c) => c.uid !== a.uid);
}

// i giocatori vedono quante carte ha il Master, non quali
export function masterView(g, pid) {
  const m = g.s.master;
  if (!m) return null;
  if (m.pid === pid) {
    const ctx = g.s.map && g.s.phase !== 'lobby' ? deckContext(g) : null;
    const w = ctx ? typeWeights(ctx) : null;
    const tot = w ? Object.values(w).reduce((a, b) => a + b, 0) : 1;
    return { ...m, ctx, odds: w && Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Math.round((v / tot) * 100)])) };
  }
  // dietro lo schermo: mano, trappole, tiri segreti e note restano al Master
  const { hand, armed, secret, notes, ...rest } = m;
  return { ...rest, handCount: hand?.length || 0, armedCount: armed?.length || 0 };
}

// ================= Strumenti del Master (Guida del Dungeon Master) =================
const needMaster = (g, player) => { if (!isMaster(g, player)) throw 'Solo il Master'; if (!g.s.master?.hand) throw 'La partita non è ancora iniziata'; return g.s.master; };
const aliveHero = (g, id) => { const h = g.hero(id); if (!h || !h.alive) throw 'Scegli un eroe in vita'; return h; };

// Prova improvvisata: «Caius, prova di Forza, CD 14». Si gioca nel turno del Master e costa 1 Trama
export function masterCheck(g, player, a) {
  const s = g.s, m = needMaster(g, player), t = s.travel;
  if (s.phase !== 'map' || (t?.stage !== 'master' && t?.stage !== 'dawn')) throw 'Le prove si chiedono nel tuo turno, sulla mappa';
  if (t.stage === 'master' && t.masterUsed) throw 'Hai già agito in questo turno';
  if (m.trame < MASTER.checkCost) throw `Serve ${MASTER.checkCost} Trama`;
  const h = aliveHero(g, a.heroId);
  if (!STAT_NAMES[a.stat]) throw 'Caratteristica sconosciuta';
  const dc = Math.round(Number(a.dc));
  if (!(dc >= 5 && dc <= 25)) throw 'La CD va da 5 a 25';
  const ok = CHECK_OUTCOMES[a.ok] || CHECK_OUTCOMES.nulla, ko = CHECK_OUTCOMES[a.ko] || CHECK_OUTCOMES.nulla;
  if (mercy(g) && ['danno', 'agguato'].some((k) => a.ok === k || a.ko === k)) throw mercyMsg(g);
  const why = String(a.text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  s.customEvent = {
    id: 'prova_master', title: `Prova del Master: ${STAT_NAMES[a.stat]}`, art: 'road', master: true,
    text: why || `Il Master chiede a {eroe} una prova di ${STAT_NAMES[a.stat]}.`,
    opts: [{ text: `Prova di ${STAT_NAMES[a.stat]} (CD ${dc})`, check: { stat: a.stat, dc }, ok: { text: `Riuscito! ${ok.name}.`, fx: ok.fx }, ko: { text: `Fallito. ${ko.name}.`, fx: ko.fx } }],
  };
  m.trame -= MASTER.checkCost;
  if (t.stage === 'master') t.masterUsed = true;
  s.party = { ...h.pos };
  m.played++;
  m.lastPlay = { seq: ++m.seq, type: 'evento', name: `Prova di ${STAT_NAMES[a.stat]} · CD ${dc}`, text: `Il Master chiede una prova a ${h.name}.`, target: h.name, icon: '🎲' };
  g.startEvent('prova_master', null, h);
  // niente voto: si passa subito al tiro, e tira solo l'eroe chiamato
  s.vote = null;
  Object.assign(s.event, { chosen: 0, stage: 'roll', check: { stat: a.stat, dc }, present: [h.id], adv: [1, -1].includes(a.adv) ? a.adv : 0 });
}

// Vantaggio (+1) o svantaggio (−1) sulla prova in corso, prima del tiro
export function masterAdv(g, player, a) {
  const s = g.s, e = s.event;
  needMaster(g, player);
  if (s.phase !== 'event' || e?.stage !== 'roll') throw 'Nessuna prova in attesa del tiro';
  e.adv = [1, -1].includes(a.mode) ? a.mode : 0;
  g.log(e.adv > 0 ? '🎭 Il Master concede vantaggio: si tirano 2d20 e si tiene il migliore.' : e.adv < 0 ? '🎭 Il Master impone svantaggio: si tirano 2d20 e si tiene il peggiore.' : '🎭 Il Master toglie vantaggio e svantaggio.', 'master');
}

// Ispirazione: premio personale per una scelta coerente con gli agganci dell'eroe
export function masterInspire(g, player, a) {
  const s = g.s, m = needMaster(g, player);
  const h = aliveHero(g, a.heroId);
  if (h.inspired) throw `${h.name} ha già l'Ispirazione`;
  if ((m.inspToday || 0) >= MASTER.inspirePerDay) throw `Al massimo ${MASTER.inspirePerDay} Ispirazioni al giorno`;
  m.inspToday = (m.inspToday || 0) + 1;
  h.inspired = true;
  const why = String(a.text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  m.played++;
  m.lastPlay = { seq: ++m.seq, type: 'imprevisto', name: `Ispirazione per ${h.name}`, text: why || `${h.name} è ispirato: avrà vantaggio sulla prossima prova.`, target: h.name, icon: '✨' };
  g.log(`✨ Il Master dà l'Ispirazione a ${h.name}${why ? `: ${why}` : ''}.`, 'master');
}
// il giocatore spende l'Ispirazione del suo eroe per avere vantaggio su questa prova
export function useInspiration(g, player, a) {
  const s = g.s, e = s.event;
  const h = g.hero(a.heroId);
  if (!h || !g.canControl(player, h)) throw 'Non controlli questo eroe';
  if (!h.inspired) throw `${h.name} non ha l'Ispirazione`;
  if (s.phase !== 'event' || e?.stage !== 'roll') throw 'Si spende prima di tirare una prova';
  if (e.present && !e.present.includes(h.id)) throw `${h.name} non partecipa a questa prova`;
  h.inspired = false;
  e.insp = h.id;
  g.log(`✨ ${h.name} spende l'Ispirazione: vantaggio sul tiro.`, 'fate');
}

// Carta X (strumento di sicurezza al tavolo): un giocatore fa saltare la scena, senza spiegazioni
export function xCard(g, player) {
  const s = g.s, e = s.event;
  if (isMaster(g, player)) throw 'La Carta X è dei giocatori';
  if (s.phase !== 'event' || !e) throw 'Nessuna scena da saltare';
  if (e.story || s.tutorial) throw 'Le scene della storia principale non si possono saltare';
  if (e.stage === 'result') throw 'La scena è già conclusa';
  s.event = null; s.vote = null; s.phase = 'map';
  g.log('✋ Una scena è stata saltata con la Carta X. Si va avanti.', 'sys');
}

// Orologi di progresso: «La pattuglia vi cerca 2/6». Visibili a tutti, li muove il Master
export function masterClock(g, player, a) {
  const m = needMaster(g, player);
  m.clocks ||= [];
  if (a.op === 'add') {
    const name = String(a.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const size = [4, 6, 8].includes(Number(a.size)) ? Number(a.size) : 6;
    if (!name) throw 'Dai un nome all\'orologio';
    if (m.clocks.length >= MASTER.clocksMax) throw `Al massimo ${MASTER.clocksMax} orologi`;
    m.clockSeq = (m.clockSeq || 0) + 1;
    m.clocks.push({ id: m.clockSeq, name, size, fill: 0 });
    g.log(`⏳ Il Master mostra un nuovo orologio: «${name}» (0/${size}).`, 'master');
    return;
  }
  const c = m.clocks.find((x) => x.id === Number(a.id));
  if (!c) throw 'Orologio sconosciuto';
  if (a.op === 'del') { m.clocks = m.clocks.filter((x) => x !== c); return; }
  if (a.op === 'tick') {
    c.fill = Math.max(0, Math.min(c.size, c.fill + (Number(a.d) < 0 ? -1 : 1)));
    g.log(`⏳ «${c.name}»: ${c.fill}/${c.size}${c.fill === c.size ? ' — COMPLETO!' : ''}`, 'master');
    if (c.fill === c.size) { m.lastPlay = { seq: ++m.seq, type: 'imprevisto', name: c.name, text: 'L\'orologio è completo: qualcosa accade.', target: null, icon: '⏳' }; }
    return;
  }
  throw 'Operazione sconosciuta';
}

// Ricompense su misura: un oggetto scelto per un eroe (2 Trame, una al giorno) o una tappa (un livello, una per atto)
export function masterReward(g, player, a) {
  const s = g.s, m = needMaster(g, player), st = stanceOf(s);
  if (s.phase !== 'map') throw 'Le ricompense si danno sulla mappa';
  // l'Avversario non fa doni: il suo bottino è la taglia sulle battaglie
  if (!st.gifts) throw 'Un Master avversario non fa ricompense: il gruppo guadagna la taglia sulle sue battaglie';
  if ((m.giftsToday || 0) >= st.giftsPerDay) throw `Al massimo ${st.giftsPerDay} doni al giorno`;
  if (a.kind === 'level') {
    m.milestones ||= {};
    if (m.milestones[s.act]) throw 'In questo atto hai già concesso una tappa';
    m.milestones[s.act] = true;
    const ups = [];
    for (const h of s.heroes) if (h.level < 12) { h.xp = 0; g.levelUp(h); ups.push(`${h.name} → Lv ${h.level}`); }
    m.lastPlay = { seq: ++m.seq, type: 'imprevisto', name: 'Una tappa del viaggio', text: `Il Master premia il gruppo: ${ups.join(', ')}.`, target: null, icon: '🏅' };
    g.log(`🏅 Tappa del Master: il gruppo sale di livello (${ups.join(', ')}).`, 'master');
    payGift(g, 3);
    return;
  }
  if (a.kind !== 'item') throw 'Ricompensa sconosciuta';
  if (m.rewardDay === s.day) throw 'Una ricompensa al giorno';
  if (m.trame < MASTER.rewardCost) throw `Servono ${MASTER.rewardCost} Trame`;
  const h = aliveHero(g, a.heroId);
  const d = ITEMS[a.base];
  if (!d) throw 'Oggetto sconosciuto';
  if (d.slot !== 'use' && d.tier > Math.min(4, s.act + 1)) throw 'Oggetto troppo potente per questo atto';
  const it = d.slot === 'use' ? g.makeItem(a.base) : g.makeItem(a.base, 'raro', [g.rng.pick(Object.keys(AFFIXES))]);
  s.bag.push(it);
  m.trame -= MASTER.rewardCost;
  m.rewardDay = s.day;
  payGift(g, MASTER.rewardCost);
  m.lastPlay = { seq: ++m.seq, type: 'imprevisto', name: `Un dono per ${h.name}`, text: `${h.name} trova: ${g.itemLabel(it)}.`, target: h.name, icon: '🎁' };
  g.log(`🎁 Il Master fa trovare a ${h.name}: ${g.itemLabel(it)} (nello zaino del gruppo).`, 'master');
}

// Tiro segreto dietro lo schermo: il risultato lo vede solo il Master
export function masterSecret(g, player, a) {
  const s = g.s, m = needMaster(g, player);
  const h = aliveHero(g, a.heroId);
  if (!STAT_NAMES[a.stat]) throw 'Caratteristica sconosciuta';
  const nat = g.rng.d(20), bonus = checkBonus(h, a.stat, s);
  m.secret = { seq: (m.secret?.seq || 0) + 1, name: h.name, stat: a.stat, nat, bonus, total: nat + bonus };
  g.log('🎭 Il Master tira un dado dietro lo schermo...', 'master');
}
export function masterNotes(g, player, a) { needMaster(g, player).notes = String(a.text || '').slice(0, 2000); }
// «Nella puntata precedente...»: il riepilogo che il Master scrive per tutti
export function masterRecap(g, player, a) {
  const m = needMaster(g, player);
  const text = String(a.text || '').trim().slice(0, 800);
  if (!text) throw 'Scrivi il riepilogo';
  m.recap = { seq: (m.recap?.seq || 0) + 1, text };
  g.log('📖 Il Master ha scritto il riepilogo: «Nella puntata precedente...»', 'master');
}

// Percezione: la Vedetta scopre e disinnesca le trappole vicine (raggio 1 con 3+, 2 con 5+)
export function spotTraps(g, h, v) {
  const m = g.s.master;
  const r = v >= 5 ? 2 : v >= 3 ? 1 : -1;
  if (!m?.armed?.length || r < 0) return;
  const found = m.armed.filter((x) => hexDist(x, h.pos) <= r);
  if (!found.length) return;
  m.armed = m.armed.filter((x) => !found.includes(x));
  m.lastPlay = { seq: ++m.seq, type: 'trappola', name: 'Trappola scoperta!', text: `${h.name} scorge ${found.length === 1 ? 'una trappola nascosta e la disinnesca' : `${found.length} trappole nascoste e le disinnesca`}.`, target: h.name, icon: '👁' };
  g.log(`👁 ${h.name} fa la guardia e scopre ${found.length === 1 ? 'una trappola del Master' : `${found.length} trappole del Master`}: disinnescate!`, 'good');
}
// Indizi: chi si ferma accanto a una trappola con un indizio lo nota
export function trapHints(g, h) {
  const m = g.s.master;
  for (const x of m?.armed || []) {
    if (!x.hint || x.hinted || hexDist(x, h.pos) > 1) continue;
    x.hinted = true;
    m.say = { seq: (m.say?.seq || 0) + 1, text: x.hint, as: `🔎 Indizio — ${h.name} nota` };
    g.log(`🔎 ${h.name} nota qualcosa: «${x.hint}»`, 'info');
  }
}
