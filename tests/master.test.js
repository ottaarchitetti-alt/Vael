// Modalità Master: ruolo nella lobby, mano nascosta, pesca pesata e carte giocate
import test from 'node:test';
import assert from 'node:assert';
import { Game } from '../server/game.js';
import { RNG } from '../server/rng.js';
import { drawCard, typeWeights, deckContext } from '../server/master.js';
import { MASTER } from '../shared/data/master.js';
import { hkey, hexDist } from '../shared/rules.js';
import { startCombat } from '../server/combat.js';

function setup(seed = 7) {
  const g = new Game(() => {});
  g.fixedSeed = seed; g.rng = new RNG(seed);
  // i timer finiscono in una coda: il test li esegue uno alla volta quando vuole
  g.q = [];
  g.timer = (fn) => g.q.push(fn);
  const host = g.addPlayer({ name: 'Anna', isHost: true });
  const master = g.addPlayer({ name: 'Bruno' });
  g.handle(host, { type: 'set_mode', mode: 'online', goal: 'master' });
  return { g, host, master };
}
const give = (g, type, extra = {}) => { const c = { ...drawCard(g, type), ...extra }; g.s.master.hand.push(c); g.s.master.trame = 6; return c; };

test('lobby: un solo Master, che non guida eroi', () => {
  const { g, host, master } = setup();
  g.handle(master, { type: 'master_claim' });
  assert.equal(g.s.master.pid, master.id);
  assert.throws(() => g.handle(host, { type: 'master_claim' }), /già Bruno/);
  assert.throws(() => g.handle(master, { type: 'create_hero', name: 'X', cls: 'lama' }), /non guida eroi/);
  assert.throws(() => g.handle(host, { type: 'start' }), /almeno un eroe/);
  g.handle(host, { type: 'create_hero', name: 'Kael', cls: 'lama' });
  assert.throws(() => g.handle(host, { type: 'assign_hero', heroId: g.s.heroes[0].id, playerId: master.id }), /non guida eroi/);
  g.handle(host, { type: 'start' });
  assert.equal(g.s.phase, 'event'); // prologo dell'atto
  assert.equal(g.s.master.hand.length, MASTER.drawStart);
  assert.equal(g.s.master.trame, MASTER.trameStart);
  // il Master non vota: il prologo si chiude con il solo voto del giocatore
  assert.throws(() => g.handle(master, { type: 'vote', idx: 0 }), /non vota/);
});

test('la mano è visibile solo al Master', () => {
  const { g, host, master } = setup();
  g.handle(master, { type: 'master_claim' });
  g.handle(host, { type: 'create_hero', name: 'Kael', cls: 'lama' });
  g.handle(host, { type: 'start' });
  assert.equal(g.view(master.id).master.hand.length, MASTER.drawStart);
  assert.ok(g.view(master.id).master.odds);
  assert.equal(g.view(host.id).master.hand, undefined);
  assert.equal(g.view(host.id).master.handCount, MASTER.drawStart);
});

test('pesi: con pochi PV calano i combattimenti e salgono gli imprevisti', () => {
  const full = typeWeights({ act: 1, threat: 10, biome: 'prato', hp: 1, rations: 8, fallen: 0 });
  const low = typeWeights({ act: 1, threat: 10, biome: 'prato', hp: 0.3, rations: 8, fallen: 0 });
  assert.ok(low.combattimento < full.combattimento / 2);
  assert.ok(low.imprevisto > full.imprevisto);
  const hot = typeWeights({ act: 1, threat: 80, biome: 'prato', hp: 1, rations: 8, fallen: 0 });
  assert.ok(hot.combattimento > full.combattimento && hot.terreno > full.terreno);
});

function playing() {
  const { g, host, master } = setup();
  g.handle(master, { type: 'master_claim' });
  g.handle(host, { type: 'create_hero', name: 'Kael', cls: 'lama' });
  g.handle(host, { type: 'create_hero', name: 'Mira', cls: 'lama' });
  g.handle(host, { type: 'start' });
  while (g.s.phase === 'event') {
    const e = g.s.event;
    if (e.stage === 'choose') g.handle(host, { type: 'vote', idx: e.opts.findIndex((o) => !o.locked) });
    else if (e.stage === 'roll') g.handle(host, { type: 'roll_check', heroId: e.present[0] });
    else if (e.stage === 'rolled') g.handle(host, { type: 'accept_roll' });
    else g.handle(host, { type: 'event_continue' });
  }
  assert.equal(g.s.phase, 'map');
  return { g, host, master };
}

// un eroe fa il suo turno senza muoversi (tira, sceglie il Cammino, termina)
function heroTurn(g, host) {
  g.handle(host, { type: 'travel_roll' });
  g.handle(host, { type: 'travel_assign', face: 'passi' });
  g.handle(host, { type: 'travel_confirm' });
  g.handle(host, { type: 'end_turn' });
}

test('turni del Master: alba, reazione dopo ogni eroe, costi e limiti', () => {
  const { g, host, master } = playing();
  const s = g.s, t = () => s.travel;
  s.master.trame = 6;
  // la campagna si apre con l'alba del Master: solo Terreno e Imprevisti
  assert.equal(t().stage, 'dawn');
  const ter = give(g, 'terreno', { biome: 'palude', radius: 0 });
  const tile = Object.values(s.map.tiles).find((x) => x.b !== 'palude' && !x.poi);
  const v = s.map.v;
  assert.throws(() => g.handle(host, { type: 'master_play', uid: ter.uid, q: tile.q, r: tile.r }), /Solo il Master/);
  g.handle(master, { type: 'master_play', uid: ter.uid, q: tile.q, r: tile.r });
  assert.equal(s.map.tiles[hkey(tile.q, tile.r)].b, 'palude');
  assert.equal(s.map.v, v + 1);
  assert.equal(s.master.lastPlay.type, 'terreno');
  assert.equal(t().stage, 'dawn', "all'alba si possono giocare più carte");
  const ev = give(g, 'evento');
  assert.throws(() => g.handle(master, { type: 'master_play', uid: ev.uid }), /All'alba/);
  // i giocatori non possono chiudere il turno del Master; il Master sì
  const guest = g.addPlayer({ name: 'Ciro' });
  assert.throws(() => g.handle(guest, { type: 'end_turn' }), /Tocca al Master/);
  g.disconnect(guest.id);
  g.handle(master, { type: 'master_pass' });
  assert.equal(t().stage, 'roll');
  // durante il turno di un eroe il Master aspetta
  assert.throws(() => g.handle(master, { type: 'master_play', uid: ev.uid }), /Aspetta il tuo turno/);
  // finito il turno del primo eroe tocca al Master
  const first = t().order[0];
  heroTurn(g, host);
  assert.equal(t().stage, 'master');
  assert.equal(t().masterFor, first);
  assert.throws(() => g.handle(host, { type: 'travel_roll' }), /momento/);
  // le Trame limitano le carte
  s.master.trame = 1;
  assert.throws(() => g.handle(master, { type: 'master_play', uid: ev.uid }), /Servono 2 Trame/);
  s.master.trame = 6;
  // evento sull'eroe che ha appena camminato: finita la scena tocca al prossimo eroe
  g.handle(master, { type: 'master_play', uid: ev.uid });
  assert.equal(s.phase, 'event');
  assert.equal(s.event.subject, first);
  const cb = give(g, 'combattimento');
  assert.throws(() => g.handle(master, { type: 'master_play', uid: cb.uid }), /viaggio/);
  while (s.phase === 'event') {
    const e = s.event;
    if (e.stage === 'choose') g.handle(host, { type: 'vote', idx: e.opts.findIndex((o) => !o.locked) });
    else if (e.stage === 'roll') g.handle(host, { type: 'roll_check', heroId: e.present[0] });
    else if (e.stage === 'rolled') g.handle(host, { type: 'accept_roll' });
    else g.handle(host, { type: 'event_continue' });
  }
  if (s.phase === 'combat') return; // l'evento ha portato a una battaglia: il resto lo coprono gli altri test
  assert.equal(t().stage, 'roll');
  assert.equal(t().cur, 1);
  // il secondo eroe finisce il turno: combattimento con lo sfondo scelto
  heroTurn(g, host);
  assert.equal(t().stage, 'master');
  g.handle(master, { type: 'master_play', uid: cb.uid, bg: 'rovine' });
  assert.equal(s.phase, 'combat');
  assert.equal(s.combat.bg, 'rovine');
  // in battaglia il terreno cambia lo sfondo (non serve il turno)
  const ter2 = give(g, 'terreno', { biome: 'cenere' });
  g.handle(master, { type: 'master_play', uid: ter2.uid });
  assert.equal(s.combat.bg, 'cenere');
  // un solo combattimento per giornata
  s.phase = 'map'; s.combat = null; t().stage = 'master'; t().masterUsed = false;
  const cb2 = give(g, 'combattimento');
  assert.throws(() => g.handle(master, { type: 'master_play', uid: cb2.uid }), /Al massimo/);
});

test('turni del Master: tempo scaduto, salto automatico, passi e trappole', () => {
  const { g, host, master } = playing();
  const s = g.s, t = () => s.travel;
  // alba: Vento in Poppa sul primo eroe vale al suo prossimo turno
  const first = s.heroes.find((h) => h.id === t().order[0]);
  const vento = give(g, 'imprevisto', { key: 'vento', name: 'Vento in Poppa', cost: 1 });
  g.handle(master, { type: 'master_play', uid: vento.uid, heroId: first.id });
  assert.equal(s.stepMods[first.id], 2);
  // trappola: un evento preparato sulla casella accanto al primo eroe
  const ev = give(g, 'evento');
  const near = Object.values(s.map.tiles).find((x) => Math.abs(x.q - first.pos.q) + Math.abs(x.r - first.pos.r) + Math.abs((x.q + x.r) - (first.pos.q + first.pos.r)) === 2 && !x.poi && !['monti', 'acqua'].includes(x.b) && !s.heroes.some((h) => h.pos.q === x.q && h.pos.r === x.r));
  g.handle(master, { type: 'master_arm', uid: ev.uid, q: near.q, r: near.r });
  assert.equal(s.master.armed.length, 1);
  assert.equal(g.view(host.id).master.armed, undefined);
  assert.equal(g.view(host.id).master.armedCount, 1);
  assert.equal(s.master.lastPlay.type, 'trappola');
  // il tempo dell'alba scade: il Master passa da solo
  while (g.q.length && t().stage === 'dawn') g.q.shift()();
  assert.equal(t().stage, 'roll');
  // il primo eroe tira: i passi includono il +2 del Master, poi entra nella trappola
  g.handle(host, { type: 'travel_roll' });
  g.handle(host, { type: 'travel_assign', face: 'passi' });
  const die = t().die;
  g.handle(host, { type: 'travel_confirm' });
  assert.equal(t().steps, Math.min(7, die.v + (die.face === 'passi' ? 1 : 0)) + 4 + 2);
  assert.equal(s.stepMods[first.id], undefined);
  s.map.tiles[hkey(near.q, near.r)].rev = true;
  g.handle(host, { type: 'move', q: near.q, r: near.r });
  assert.equal(s.phase, 'event');
  assert.equal(s.event.id, ev.event);
  assert.equal(s.master.armed.length, 0);
  // senza carte giocabili il turno del Master si salta da solo
  s.phase = 'map'; s.event = null; s.vote = null;
  s.master.trame = 0;
  g.handle(host, { type: 'end_turn' });
  assert.equal(t().stage, 'roll');
  assert.equal(t().cur, 1);
});

test('alba: il Master guadagna Trame e pesca fino alla mano massima', () => {
  const { g, master } = playing();
  const s = g.s;
  s.master.hand = s.master.hand.slice(0, 2);
  s.master.trame = 5;
  g.nightfall();
  assert.equal(s.master.hand.length, MASTER.handMax);
  assert.equal(s.master.trame, MASTER.trameMax);
  g.handle(master, { type: 'master_discard', uid: s.master.hand[0].uid });
  assert.equal(s.master.hand.length, MASTER.handMax - 1);
  assert.ok(deckContext(g).hp > 0);
});

test('in battaglia il Master comanda i nemici e narra al tavolo', () => {
  const { g, host, master } = playing();
  const s = g.s;
  s.afterCombat = 'map';
  startCombat(g, ['lupo_bruma', 'spettro_bruma'], {});
  // si avanza finché tocca a un nemico: gli eroi attaccano, i timer si eseguono uno alla volta
  for (let i = 0; i < 60 && !s.combat.masterWait; i++) {
    const c = s.combat, u = c.units.find((x) => x.id === c.active);
    if (u?.side === 'hero' && !u.acted) {
      const foe = c.units.filter((x) => x.side === 'enemy' && x.alive).sort((a, b) => a.row - b.row)[0];
      g.handle(host, { type: 'combat', kind: 'attack', target: foe.id });
    } else if (g.q.length) g.q.shift()();
  }
  const c = s.combat;
  assert.ok(c.masterWait, 'il nemico aspetta il Master');
  const foe = c.units.find((x) => x.id === c.active);
  assert.equal(foe.side, 'enemy');
  const front = c.units.find((x) => x.side === 'hero' && x.alive && x.row === 0) || c.units.find((x) => x.side === 'hero' && x.alive);
  assert.throws(() => g.handle(host, { type: 'master_enemy', skill: 'attacco', target: front.id }), /Solo il Master/);
  assert.throws(() => g.handle(master, { type: 'master_enemy', skill: 'attacco', target: foe.id }), /eroe da colpire/);
  assert.throws(() => g.handle(master, { type: 'master_enemy', skill: 'sole_nero', target: front.id }), /non disponibile/);
  const hp = front.hp, seq = c.seq;
  g.handle(master, { type: 'master_enemy', skill: 'attacco', target: front.id });
  assert.equal(c.last.actor, foe.id);
  assert.ok(c.last.seq > seq);
  assert.ok(front.hp <= hp);
  assert.equal(c.masterWait, null);
  // il timeout scaduto dopo l'ordine non fa nulla
  assert.doesNotThrow(() => g.q.shift()());
  // automatico: i nemici tornano all'IA per il resto della battaglia
  g.handle(master, { type: 'master_enemy', kind: 'auto_toggle' });
  assert.equal(c.masterAuto, true);
  // la voce del Master
  assert.throws(() => g.handle(host, { type: 'master_say', text: 'ciao' }), /Solo il Master/);
  g.handle(master, { type: 'master_say', text: '  Un ululato   squarcia la notte. ' });
  assert.equal(s.master.say.text, 'Un ululato squarcia la notte.');
  assert.equal(g.view(host.id).master.say.seq, 1);
});

// ---------------- strumenti del Master (Guida del Dungeon Master) ----------------
function inMasterTurn() {
  const ctx = playing();
  ctx.g.s.master.trame = 6;
  assert.equal(ctx.g.s.travel.stage, 'dawn');
  return ctx;
}
function resolveEvent(g, host) {
  while (g.s.phase === 'event') {
    const e = g.s.event;
    if (e.stage === 'choose') g.handle(host, { type: 'vote', idx: e.opts.findIndex((o) => !o.locked) });
    else if (e.stage === 'roll') g.handle(host, { type: 'roll_check', heroId: e.present[0] });
    else if (e.stage === 'rolled') g.handle(host, { type: 'accept_roll' });
    else g.handle(host, { type: 'event_continue' });
  }
}

test('prova improvvisata, vantaggio/svantaggio e Ispirazione', () => {
  const { g, host, master } = inMasterTurn();
  const s = g.s, [a, b] = s.heroes;
  assert.throws(() => g.handle(host, { type: 'master_check', heroId: a.id, stat: 'str', dc: 12 }), /Solo il Master/);
  assert.throws(() => g.handle(master, { type: 'master_check', heroId: a.id, stat: 'str', dc: 40 }), /CD/);
  g.handle(master, { type: 'master_check', heroId: a.id, stat: 'str', dc: 12, ok: 'oro', ko: 'danno', adv: -1, text: 'Il ponte cede sotto i piedi di {eroe}' });
  assert.equal(s.phase, 'event');
  assert.equal(s.event.stage, 'roll');
  assert.deepEqual(s.event.present, [a.id]);
  assert.equal(s.vote, null);
  assert.equal(s.master.trame, 5);
  assert.throws(() => g.handle(host, { type: 'roll_check', heroId: b.id }), /lontano/);
  // il Master cambia idea: vantaggio
  g.handle(master, { type: 'master_adv', mode: 1 });
  g.handle(host, { type: 'roll_check', heroId: a.id });
  assert.equal(s.event.roll.adv, 1);
  assert.equal(s.event.roll.dice.length, 2);
  assert.equal(s.event.roll.nat, Math.max(...s.event.roll.dice));
  resolveEvent(g, host);
  // Ispirazione: il Master la dà, il giocatore la spende per avere vantaggio
  g.handle(master, { type: 'master_inspire', heroId: b.id, text: 'Ha difeso un estraneo' });
  assert.equal(b.inspired, true);
  assert.throws(() => g.handle(master, { type: 'master_inspire', heroId: b.id }), /già/);
  g.handle(master, { type: 'master_inspire', heroId: a.id });
  assert.throws(() => g.handle(master, { type: 'master_inspire', heroId: a.id }), /Al massimo|già/);
  s.travel.stage = 'master'; s.travel.masterUsed = false; s.phase = 'map';
  g.handle(master, { type: 'master_check', heroId: b.id, stat: 'spi', dc: 10, adv: -1 });
  g.handle(host, { type: 'use_inspiration', heroId: b.id });
  assert.equal(b.inspired, false);
  g.handle(host, { type: 'roll_check', heroId: b.id });
  assert.equal(s.event.roll.adv, 0, 'vantaggio e svantaggio si annullano');
  assert.equal(s.event.roll.dice, null);
});

test('costruttore di incontri: difficoltà e costo in Trame', () => {
  const { g, master } = inMasterTurn();
  const s = g.s;
  s.travel.stage = 'master'; s.travel.masterUsed = false;
  const cb = give(g, 'combattimento');
  assert.throws(() => g.handle(master, { type: 'master_play', uid: cb.uid, enemies: ['vescovo'] }), /non disponibile/);
  assert.throws(() => g.handle(master, { type: 'master_play', uid: cb.uid, enemies: Array(5).fill('cavaliere_vuoto') }), /letale/);
  g.handle(master, { type: 'master_play', uid: cb.uid, enemies: ['lupo_bruma'] });
  assert.equal(s.phase, 'combat');
  assert.deepEqual(s.combat.units.filter((u) => u.side === 'enemy').map((u) => u.enemyId), ['lupo_bruma']);
  assert.equal(s.master.trame, 5, 'un incontro facile costa 1 Trama');
});

test('battaglia: morale dei nemici e azioni leggendarie del boss', () => {
  const { g, host, master } = playing();
  const s = g.s;
  s.afterCombat = 'map';
  startCombat(g, ['lampionaio', 'lupo_bruma'], { boss: true });
  const c = s.combat;
  assert.equal(c.legendLeft, 3);
  let legend = false, fled = false;
  for (let i = 0; i < 200 && c.phase === 'fight' && !(legend && fled); i++) {
    const u = c.units.find((x) => x.id === c.active);
    if (c.legendWait && !legend) {
      const hero = c.units.find((x) => x.side === 'hero' && x.alive);
      assert.throws(() => g.handle(host, { type: 'master_enemy', kind: 'legendary', act: 'colpo', target: hero.id }), /Solo il Master/);
      g.handle(master, { type: 'master_enemy', kind: 'legendary', act: 'ruggito' });
      assert.equal(c.legendLeft, 1);
      assert.equal(c.last.name, 'Ruggito Leggendario');
      assert.throws(() => g.handle(master, { type: 'master_enemy', kind: 'legendary', act: 'rigenera' }), /momento|Restano/);
      legend = true;
    } else if (c.masterWait && u?.enemyId === 'lupo_bruma' && !fled) {
      assert.throws(() => g.handle(master, { type: 'master_enemy', kind: 'flee' }), /metà PV/);
      u.hp = 5;
      g.handle(master, { type: 'master_enemy', kind: 'flee' });
      assert.equal(u.alive, false);
      assert.equal(u.fled, true);
      fled = true;
    } else if (c.masterWait) g.handle(master, { type: 'master_enemy', kind: 'auto' });
    else if (c.legendWait) g.handle(master, { type: 'master_enemy', kind: 'legendary', act: 'pass' });
    else if (u?.side === 'hero' && !u.acted) g.handle(host, { type: 'combat', kind: 'defend' });
    else if (g.q.length) g.q.shift()();
  }
  assert.ok(legend, 'il Master ha avuto la finestra per un\'azione leggendaria');
  assert.ok(fled, 'il lupo ferito è fuggito');
});

test('Vedetta, agganci, orologi, ricompense, schermo, PNG, riepilogo e Carta X', () => {
  const { g, host, master } = inMasterTurn();
  const s = g.s;
  const h = s.heroes.find((x) => x.id === s.travel.order[0]);
  const t1 = Object.values(s.map.tiles).find((x) => hexDist(x, h.pos) === 1 && !x.poi && !['monti', 'acqua'].includes(x.b) && !s.heroes.some((o) => o.pos.q === x.q && o.pos.r === x.r));
  const ev = give(g, 'evento');
  g.handle(master, { type: 'master_arm', uid: ev.uid, q: t1.q, r: t1.r, hint: 'Erba calpestata di fresco' });
  // la Vedetta con 5+ scopre la trappola entro 2 caselle
  g.handle(master, { type: 'master_pass' });
  g.handle(host, { type: 'travel_roll' });
  s.travel.die.v = 5;
  g.handle(host, { type: 'travel_assign', face: 'vedetta' });
  g.handle(host, { type: 'travel_confirm' });
  assert.equal(s.master.armed.length, 0);
  assert.equal(s.master.lastPlay.name, 'Trappola scoperta!');
  // agganci personali
  assert.ok(h.hooks.ideale && h.hooks.legame && h.hooks.difetto);
  // orologi
  g.handle(master, { type: 'master_clock', op: 'add', name: 'La pattuglia vi cerca', size: 4 });
  const ck = s.master.clocks[0];
  for (let i = 0; i < 5; i++) g.handle(master, { type: 'master_clock', op: 'tick', id: ck.id, d: 1 });
  assert.equal(ck.fill, 4);
  assert.equal(g.view(host.id).master.clocks[0].fill, 4);
  assert.throws(() => g.handle(host, { type: 'master_clock', op: 'tick', id: ck.id }), /Solo il Master/);
  // ricompense
  s.master.trame = 6;
  const bag = s.bag.length;
  g.s.masterStance = 'con';
  g.handle(master, { type: 'master_reward', kind: 'item', heroId: h.id, base: 'spada_lunga' });
  assert.equal(s.bag.length, bag + 1);
  assert.equal(s.bag.at(-1).rarity, 'raro');
  assert.throws(() => g.handle(master, { type: 'master_reward', kind: 'item', heroId: h.id, base: 'pozione' }), /al giorno/);
  const lv = h.level;
  g.handle(master, { type: 'master_reward', kind: 'level' });
  assert.equal(h.level, lv + 1);
  assert.throws(() => g.handle(master, { type: 'master_reward', kind: 'level' }), /tappa|doni/);
  // tiro segreto e note: non arrivano ai giocatori
  g.handle(master, { type: 'master_secret', heroId: h.id, stat: 'luk' });
  g.handle(master, { type: 'master_notes', text: 'Il barcaiolo è una spia' });
  assert.ok(s.master.secret.total);
  assert.equal(g.view(host.id).master.secret, undefined);
  assert.equal(g.view(host.id).master.notes, undefined);
  assert.equal(g.view(master.id).master.notes, 'Il barcaiolo è una spia');
  // PNG e riepilogo
  g.handle(master, { type: 'master_say', text: 'Chi va là?', as: 'Ugo delle Lanterne' });
  assert.equal(s.master.say.as, 'Ugo delle Lanterne');
  g.handle(master, { type: 'master_recap', text: 'Avete lasciato Morsa sotto la pioggia di cenere.' });
  assert.equal(g.view(host.id).master.recap.seq, 1);
  // Carta X: un giocatore salta una scena del Master
  s.travel.stage = 'master'; s.travel.masterUsed = false; s.phase = 'map';
  const ev2 = give(g, 'evento');
  g.handle(master, { type: 'master_play', uid: ev2.uid });
  assert.equal(s.phase, 'event');
  assert.throws(() => g.handle(master, { type: 'x_card' }), /giocatori/);
  g.handle(host, { type: 'x_card' });
  assert.equal(s.phase, 'map');
  assert.notEqual(s.travel.stage, 'master', 'saltata la scena, tocca al prossimo eroe');
});

test('indizi: chi passa accanto a una trappola nota qualcosa', () => {
  const { g, host, master } = inMasterTurn();
  const s = g.s;
  const h = s.heroes.find((x) => x.id === s.travel.order[0]);
  const ok = (x) => !x.poi && !['monti', 'acqua'].includes(x.b) && !s.heroes.some((o) => o.pos.q === x.q && o.pos.r === x.r);
  const tiles = Object.values(s.map.tiles);
  // trappola a 2 caselle; l'eroe si ferma a 1 casella da lei
  const trap = tiles.find((x) => hexDist(x, h.pos) === 2 && ok(x) && tiles.some((m) => hexDist(m, h.pos) === 1 && hexDist(m, x) === 1 && ok(m)));
  const mid = tiles.find((m) => hexDist(m, h.pos) === 1 && hexDist(m, trap) === 1 && ok(m));
  const ev = give(g, 'evento');
  g.handle(master, { type: 'master_arm', uid: ev.uid, q: trap.q, r: trap.r, hint: 'Un odore di zolfo' });
  g.handle(master, { type: 'master_pass' });
  g.handle(host, { type: 'travel_roll' });
  g.handle(host, { type: 'travel_assign', face: 'passi' });
  g.handle(host, { type: 'travel_confirm' });
  mid.rev = true;
  g.handle(host, { type: 'move', q: mid.q, r: mid.r });
  assert.equal(s.master.say.text, 'Un odore di zolfo');
  assert.equal(s.master.armed.length, 1);
});

test('lato del Master: scelta in lobby, pietà, taglia, doni e agguato con i vicini', () => {
  // la scelta si fa solo nella lobby, dal Master o dall'host
  const lob = setup();
  const guest = lob.g.addPlayer({ name: 'Ciro' });
  assert.throws(() => lob.g.handle(guest, { type: 'master_stance', stance: 'con' }), /Master/);
  lob.g.handle(lob.host, { type: 'master_stance', stance: 'con' });
  assert.equal(lob.g.s.masterStance, 'con');

  // Avversario (predefinito)
  const { g, master } = playing();
  const s = g.s;
  const reactTurn = () => { s.phase = 'map'; Object.assign(s.travel, { stage: 'master', masterUsed: false }); s.master.combatsToday = 0; };
  // l'Avversario non pesca doni
  for (let i = 0; i < 40; i++) assert.ok(!drawCard(g, 'imprevisto').good);
  assert.throws(() => g.handle(master, { type: 'master_reward', kind: 'level' }), /avversario/);
  // Regola della pietà: gruppo allo stremo, niente battaglie
  for (const h of s.heroes) h.hp = 1;
  reactTurn();
  const amb = give(g, 'combattimento', { key: 'agguato', name: 'Agguato', cost: 2 });
  assert.throws(() => g.handle(master, { type: 'master_play', uid: amb.uid, heroId: s.heroes[0].id }), /pietà/);
  // a PV pieni l'agguato scatta: i nemici hanno la prima mossa, il compagno vicino accorre, c'è la taglia
  for (const h of s.heroes) h.hp = 9999;
  const [kael, mira] = s.heroes;
  const far = Object.values(s.map.tiles).find((t) => hexDist(t, kael.pos) === 2);
  mira.pos = { q: far.q, r: far.r };
  g.handle(master, { type: 'master_play', uid: amb.uid, heroId: kael.id });
  assert.equal(s.phase, 'combat');
  assert.ok(s.combat.ambush);
  assert.equal(s.combat.bounty, 0.25);
  assert.ok(s.combat.units.some((u) => u.heroId === mira.id), 'il compagno entro 3 caselle entra in battaglia');
  assert.ok(s.log.some((l) => /Accorrono in aiuto: Mira/.test(l.t)));

  // Alleato: doni limitati e ognuno fa avanzare la Cenere Marea
  const a = playing();
  a.g.s.masterStance = 'con';
  const as = a.g.s;
  as.master.trame = 6; as.master.giftsToday = 0;
  const before = as.threat;
  for (let i = 0; i < 2; i++) {
    const c = give(a.g, 'imprevisto', { key: 'selvaggina', name: 'Selvaggina', good: true, cost: 1 });
    as.phase = 'map'; as.travel.stage = 'dawn';
    a.g.handle(a.master, { type: 'master_play', uid: c.uid });
  }
  assert.equal(as.threat, before + 4);
  const c3 = give(a.g, 'imprevisto', { key: 'selvaggina', name: 'Selvaggina', good: true, cost: 1 });
  assert.throws(() => a.g.handle(a.master, { type: 'master_play', uid: c3.uid }), /2 doni/);
});
