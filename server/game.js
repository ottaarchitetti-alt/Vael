// Stato della campagna e dispatcher delle azioni (server autoritativo)
import crypto from 'node:crypto';
import { RNG } from './rng.js';
import { generateMap, generateTutorialMap, reveal, findPath } from './mapgen.js';
import { startCombat, heroAction, availableActions, syncHeroes, masterEnemyAction } from './combat.js';
import { writeSave, listSaves, readSave, readLegends, addLegends } from './save.js';
import { CLASSES } from '../shared/data/classes.js';
import { ITEMS, AFFIXES, RARITY } from '../shared/data/items.js';
import { TALENTS, TRAITS, TRANSFORMS, BONDS, cleanLook } from '../shared/data/heroes.js';
import { EVENTS, CAMP_SCENES, SOLO_SCENES } from '../shared/data/events.js';
import { STORY_EVENTS, STORY, CHAPTERS, computeEnding } from '../shared/data/story.js';
import { newAbyss, nextFloor, chooseDoor, enterRoom, abyssDefeat } from './abyss.js';
import { TUTORIAL_STORY, TUTORIAL_EVENTS, TUTORIAL_HEROES, TUTORIAL_ENDING } from '../shared/data/tutorial.js';
import { MYTHIC, BIOMES, ACTS, FACTIONS } from '../shared/data/mythic.js';
import { heroDerived, checkBonus, xpToNext, MAX_LEVEL, MAX_HEROES, SLOTS, hkey, STAT_NAMES, itemPrice, JOURNEY, hexDist } from '../shared/rules.js';
import { isMaster, masterSetup, masterDawn, masterPlay, masterDiscard, masterView, masterSay, masterCanAct, masterArm, masterPass, triggerTrap,
  masterCheck, masterAdv, masterInspire, useInspiration, xCard, masterClock, masterReward, masterSecret, masterNotes, masterRecap, spotTraps, trapHints, masterStance } from './master.js';
import { HOOKS } from '../shared/data/heroes.js';
import { MASTER, stanceOf } from '../shared/data/master.js';

const PLAYER_COLORS = ['#ffb547', '#7fd4ff', '#b58bff', '#7dff9a', '#ff7a8a', '#e8e0c8'];
const allEvents = (id, s) => EVENTS[id] || STORY_EVENTS[id] || TUTORIAL_EVENTS[id] || (s?.customEvent?.id === id ? s.customEvent : null);
export const MODES = ['local', 'online'];
export const GOALS = ['campaign', 'abyss', 'master'];

export class Game {
  constructor(onChange) {
    this.onChange = onChange;
    this.players = {}; // id -> {id, name, token, color, isHost, connected}
    this.timers = new Set();
    this.rng = new RNG(crypto.randomInt(1, 2 ** 31));
    this.mode = 'online'; // 'local' = un solo PC, 'online' = stanza con codice
    this.goal = 'campaign'; // 'campaign' = storia in 3 atti, 'abyss' = Abisso Senza Fondo
    this.s = this.lobbyState();
    this.pending = false;
  }

  lobbyState() {
    return { phase: 'lobby', heroes: [], log: [], seq: 0, version: 1, mode: this.mode, goal: this.goal, master: null };
  }

  // ---------------- utilità ----------------
  changed() {
    if (this.pending) return;
    this.pending = true;
    setImmediate(() => { this.pending = false; this.onChange(); });
  }
  timer(fn, ms) {
    const t = setTimeout(() => { this.timers.delete(t); try { fn(); } catch (e) { console.error(e); } }, ms);
    this.timers.add(t);
  }
  clearTimers() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
  log(text, kind = 'info') {
    this.s.log.push({ id: ++this.s.seq, t: text, k: kind, day: this.s.day || 0 });
    if (this.s.log.length > 120) this.s.log.splice(0, this.s.log.length - 120);
  }
  chron(text) { (this.s.chronicle ||= []).push({ act: this.s.act, text }); }
  host() { return Object.values(this.players).find((p) => p.isHost); }
  connected() { return Object.values(this.players).filter((p) => p.connected); }
  // chi vota: tutti i giocatori connessi tranne il Master, che racconta e non sceglie per il gruppo
  voters() { return this.connected().filter((p) => p.id !== this.s.master?.pid); }
  hero(id) { return this.s.heroes.find((h) => h.id === id); }
  aliveHeroes() { return this.s.heroes.filter((h) => h.alive); }
  canControl(player, hero) {
    if (!hero || !player) return false;
    if (hero.owner === player.id) return true;
    const owner = this.players[hero.owner];
    return player.isHost && (!owner || !owner.connected);
  }
  heroName(h) { return h ? h.name : 'qualcuno'; }
  story() { return this.s.tutorial ? TUTORIAL_STORY : STORY[this.s.act]; }
  // ---- viaggio individuale: ogni eroe ha la sua pedina ----
  activeHero() { const t = this.s.travel; return t?.order ? this.hero(t.order[t.cur]) : null; }
  syncFocus() { const h = this.activeHero(); if (h?.pos) this.s.party = { ...h.pos }; }
  heroesNear(pos, d, aliveOnly = true) { return this.s.heroes.filter((h) => (!aliveOnly || h.alive) && h.pos && hexDist(h.pos, pos) <= d); }
  speedOrder() {
    const s = this.s;
    return this.aliveHeroes().map((h) => [h, heroDerived(h, s).spd]).sort((a, b) => b[1] - a[1] || a[0].name.localeCompare(b[0].name)).map(([h]) => h.id);
  }
  newDayTravel(prev) {
    const order = this.speedOrder();
    return { stage: 'roll', order, cur: 0, done: [], die: null, steps: 0, wide: false, rollId: prev?.rollId || 0, vedetta: 0 };
  }

  // ---------------- giocatori ----------------
  addPlayer({ name, token, isHost }) {
    let p = Object.values(this.players).find((x) => x.token === token);
    if (p) { p.connected = true; if (name) p.name = name; if (isHost) p.isHost = true; return p; }
    if (isHost) for (const x of Object.values(this.players)) x.isHost = false;
    const id = 'P' + crypto.randomBytes(3).toString('hex');
    const used = Object.values(this.players).map((x) => x.color);
    p = { id, name: (name || 'Viandante').slice(0, 20), token: token || crypto.randomBytes(8).toString('hex'), color: PLAYER_COLORS.find((c) => !used.includes(c)) || '#fff', isHost: !!isHost, connected: true };
    this.players[id] = p;
    // riassegna eroi caricati da un salvataggio al giocatore con lo stesso nome
    for (const h of this.s.heroes) if (h.ownerName === p.name && (!this.players[h.owner]?.connected || this.players[h.owner]?.name !== h.ownerName)) h.owner = p.id;
    this.log(`${p.name} si unisce alla compagnia.`, 'sys');
    this.changed();
    return p;
  }
  disconnect(pid) {
    const p = this.players[pid];
    if (!p) return;
    p.connected = false;
    this.log(`${p.name} si è disconnesso.`, 'sys');
    this.tryResolveVote();
    this.changed();
  }

  // ---------------- oggetti ----------------
  makeItem(base, rarity = 'comune', affixes = []) {
    const it = { uid: crypto.randomBytes(4).toString('hex'), base, rarity, affixes };
    it.name = this.composeName(it);
    return it;
  }
  composeName(it) {
    const d = ITEMS[it.base];
    const pre = it.affixes.map((a) => AFFIXES[a]).filter((a) => a.prefix).map((a) => a.name);
    const suf = it.affixes.map((a) => AFFIXES[a]).filter((a) => !a.prefix).map((a) => a.name);
    return [d.name, ...pre].join(' ') + (suf.length ? ' ' + suf.join(' ') : '');
  }
  itemLabel(it) { return it.name || ITEMS[it.base].name; }
  randomLoot(q = 'any') {
    const act = this.s.act || 1;
    const tierMax = Math.min(4, act + (q === 'epic' ? 1 : 0));
    const tierMin = Math.max(1, act - 1);
    if (q === 'any' && this.rng.chance(0.35)) return this.makeItem(this.rng.pick(['pozione', 'pozione', 'etere', 'sali', 'bomba_cenere', 'olio_lume']));
    const pool = Object.entries(ITEMS).filter(([, d]) => d.slot !== 'use' && d.tier >= tierMin && d.tier <= tierMax).map(([id]) => id);
    const rarity = q === 'epic' ? this.rng.weighted([['raro', 30], ['epico', 50], ['mitico', 20]])
      : q === 'rare' ? this.rng.weighted([['raro', 60], ['epico', 32], ['mitico', 8]])
        : this.rng.weighted([['comune', 55], ['raro', 30], ['epico', 12], ['mitico', 3]]);
    const nA = RARITY[rarity].affixes;
    const affs = this.rng.shuffle(Object.keys(AFFIXES)).slice(0, nA);
    return this.makeItem(this.rng.pick(pool), rarity, affs);
  }
  shopStock(kind) {
    const out = ['pozione', 'pozione', 'etere', 'sali', 'olio_lume'].map((b) => this.makeItem(b));
    if (this.s.act >= 2) out.push(this.makeItem('pozione_grande'), this.makeItem('brace_vitale'), this.makeItem('bomba_cenere'));
    else out.push(this.makeItem('brace_vitale'));
    const n = kind === 'ombra' || kind === 'sale' ? 4 : 6;
    for (let i = 0; i < n; i++) out.push(this.randomLoot(kind === 'ombra' ? 'rare' : 'shop'));
    return out;
  }

  // ---------------- XP e livelli ----------------
  grantXp(xp) {
    const ups = [];
    for (const h of this.s.heroes) {
      if (h.level >= MAX_LEVEL) continue;
      h.xp += h.alive ? xp : Math.round(xp / 2);
      while (h.level < MAX_LEVEL && h.xp >= xpToNext(h.level)) {
        h.xp -= xpToNext(h.level);
        this.levelUp(h);
        ups.push(`${h.name} → Lv ${h.level}`);
      }
    }
    return ups;
  }
  levelUp(h) {
    h.level++;
    const cls = CLASSES[h.cls];
    const d = heroDerived(h, this.s);
    if (h.alive) { h.hp = Math.min(d.maxHp, h.hp + cls.hpG * 2); h.mp = Math.min(d.maxMp, h.mp + cls.mpG * 2); }
    const opts = this.rng.shuffle(Object.keys(TALENTS).filter((t) => !h.talents.includes(t))).slice(0, 3);
    h.pendingTalents.push(opts);
    if (h.level >= 3 && !h.sub) h.pendingSub = true;
    this.log(`✦ ${h.name} sale al livello ${h.level}!`, 'good');
  }

  // ---------------- creazione eroi (lobby) ----------------
  newHero(owner, { name, cls, look, skin, hair, legend }) {
    if (!CLASSES[cls]) throw 'Classe sconosciuta';
    const id = 'H' + crypto.randomBytes(3).toString('hex');
    const traits = this.rng.shuffle(Object.keys(TRAITS)).slice(0, 2);
    const hooks = this.rollHooks();
    const h = {
      id, owner: owner.id, ownerName: owner.name, name: (name || 'Senza Nome').slice(0, 18), cls, sub: null, job: null,
      level: 1, xp: 0, hp: 1, mp: 1, alive: true, bonusStats: {}, equip: {}, talents: [], traits, transforms: [], bonds: {},
      age: this.rng.int(19, 34), look: cleanLook({ skin, hair, ...(look || {}) }),
      pendingTalents: [], pendingSub: false, row: CLASSES[cls].row, legend: false, kills: 0, hooks, inspired: false,
    };
    if (legend) {
      const L = readLegends().find((x) => x.id === legend);
      if (L) {
        Object.assign(h, { name: L.name, cls: L.cls, traits: L.traits, transforms: L.transforms || [], look: cleanLook(L.look), age: L.age + 20, legend: true, title: L.title });
      }
    }
    for (const b of CLASSES[h.cls].start) {
      const it = this.makeItem(b);
      const slot = ITEMS[b].slot === 'acc' ? (h.equip.acc1 ? 'acc2' : 'acc1') : ITEMS[b].slot;
      h.equip[slot] = it;
    }
    const d = heroDerived(h, null);
    h.hp = d.maxHp; h.mp = d.maxMp;
    return h;
  }

  rollHooks() { return Object.fromEntries(Object.entries(HOOKS).map(([k, list]) => [k, this.rng.pick(list)])); }

  // ---------------- campagna ----------------
  newCampaign({ tutorial = false } = {}) {
    const s = this.s;
    // fixedSeed serve solo ai test: rende la partita ripetibile (in gioco il seme è sempre casuale)
    const seed = this.fixedSeed ?? crypto.randomInt(1, 2 ** 31);
    s.tutorial = tutorial;
    this.rng = new RNG(seed);
    Object.assign(s, {
      phase: 'map', seed, act: 1, day: 1, threat: 5, fate: 3, fateMax: 5, gold: 60, rations: 8,
      bag: [], flags: {}, rep: { lantern: 0, moth: 0, salt: 0, eclipse: 0 }, moral: { fiamma: 0, falena: 0, sale: 0 },
      mythic: null, crystals: 0, chronicle: [], event: null, combat: null, town: null, camp: null, chapter: null, vote: null, ending: null,
      rollSeq: 0, campaignName: tutorial ? 'Tutorial' : `Viandanti ${new Date().toLocaleDateString('it-IT')}`,
    });
    for (const b of ['pozione', 'pozione', 'pozione', 'etere', 'olio_lume']) s.bag.push(this.makeItem(b));
    for (const h of s.heroes) { const d = heroDerived(h, s); h.hp = d.maxHp; h.mp = d.maxMp; h.alive = true; }
    this.log(tutorial ? 'Il tutorial ha inizio: segui i suggerimenti della guida.' : 'La campagna ha inizio. ' + ACTS[1].name, 'title');
    this.setupAct(1);
  }

  setupAct(act) {
    const s = this.s;
    s.act = act;
    s.map = s.tutorial ? generateTutorialMap(this.rng) : generateMap(this.rng, act);
    s.party = { ...s.map.start };
    reveal(s.map, s.party.q, s.party.r, 3);
    s.map.tiles[hkey(s.party.q, s.party.r)].vis = true;
    for (const h of s.heroes) { const d = heroDerived(h, s); h.alive = true; h.hp = d.maxHp; h.mp = d.maxMp; h.pos = { ...s.map.start }; }
    s.travel = this.newDayTravel(s.travel);
    this.syncFocus();
    this.startEvent(this.story().intro, null);
  }

  // ---------------- dispatcher ----------------
  handle(player, a) {
    const s = this.s;
    if (!a || typeof a.type !== 'string') throw 'Azione non valida';
    const hostOnly = () => { if (!player.isHost) throw 'Solo l\'host può farlo'; };
    switch (a.type) {
      // ---- lobby ----
      case 'create_hero': {
        if (s.phase !== 'lobby') throw 'La partita è già iniziata';
        if (s.heroes.length >= MAX_HEROES) throw 'Il gruppo è al completo (4 eroi)';
        if (isMaster(this, player)) throw 'Il Master non guida eroi';
        if (a.legend && s.heroes.some((h) => h.legendId === a.legend)) throw 'Leggenda già nel gruppo';
        const h = this.newHero(player, a);
        if (a.legend) h.legendId = a.legend;
        s.heroes.push(h);
        this.log(`${player.name} crea ${h.name}, ${CLASSES[h.cls].name}.`, 'sys');
        break;
      }
      case 'delete_hero': {
        if (s.phase !== 'lobby') throw 'Solo nella lobby';
        const h = this.hero(a.heroId);
        if (!h || (h.owner !== player.id && !player.isHost)) throw 'Non puoi';
        s.heroes = s.heroes.filter((x) => x !== h);
        break;
      }
      case 'reroll_traits': {
        if (s.phase !== 'lobby') throw 'Solo nella lobby';
        const h = this.hero(a.heroId);
        if (!h || h.owner !== player.id) throw 'Non puoi';
        if (h.legend) throw 'Le leggende non cambiano';
        h.traits = this.rng.shuffle(Object.keys(TRAITS)).slice(0, 2);
        h.hooks = this.rollHooks();
        const d = heroDerived(h, null); h.hp = d.maxHp; h.mp = d.maxMp;
        break;
      }
      case 'assign_hero': {
        hostOnly();
        const h = this.hero(a.heroId), p = this.players[a.playerId];
        if (!h || !p) throw 'Dati non validi';
        if (isMaster(this, p)) throw 'Il Master non guida eroi';
        h.owner = p.id; h.ownerName = p.name;
        this.log(`${h.name} ora è guidato da ${p.name}.`, 'sys');
        break;
      }
      case 'debug_combat': {
        // solo per sviluppo: avviare il server con VAEL_DEBUG=1
        hostOnly();
        if (!process.env.VAEL_DEBUG || s.phase !== 'map') throw 'Non disponibile';
        s.afterCombat = 'map';
        startCombat(this, a.boss ? [a.boss] : 'random', a.boss ? { boss: true } : {});
        break;
      }
      case 'set_mode': {
        hostOnly();
        if (s.phase !== 'lobby') throw 'Solo nella lobby';
        if (!MODES.includes(a.mode)) throw 'Modalità sconosciuta';
        this.mode = s.mode = a.mode;
        if (a.goal) { if (!GOALS.includes(a.goal)) throw 'Modalità sconosciuta'; this.goal = s.goal = a.goal; }
        // il Master gioca con altre persone: la modalità è sempre online
        if (s.goal === 'master' && a.mode === 'local') throw 'Con il Master si gioca in una stanza online';
        if (s.goal !== 'master') s.master = null;
        if (a.mode === 'local') {
          // in locale tutti gli eroi sono guidati da chi sta al PC
          for (const h of s.heroes) { h.owner = player.id; h.ownerName = player.name; }
        }
        this.log(a.mode === 'local' ? 'Campagna locale: guiderai tutti gli eroi da questo PC.' : 'Campagna online: invita i compagni con il codice stanza.', 'sys');
        break;
      }
      case 'set_goal': {
        hostOnly();
        if (s.phase !== 'lobby') throw 'Solo nella lobby';
        if (!GOALS.includes(a.goal)) throw 'Modalità sconosciuta';
        this.goal = s.goal = a.goal;
        if (a.goal === 'master') this.mode = s.mode = 'online';
        else s.master = null;
        break;
      }
      // ---- Master ----
      case 'master_claim': {
        if (s.goal !== 'master') throw 'Questa partita non ha un Master';
        const cur = s.master && this.players[s.master.pid];
        if (cur && cur.connected && cur.id !== player.id) throw `Il Master è già ${cur.name}: uno solo per stanza`;
        if (s.heroes.some((h) => h.owner === player.id)) throw 'Il Master non guida eroi: rimuovi o cedi prima i tuoi';
        s.master = { ...(s.master || {}), pid: player.id, name: player.name };
        this.log(`🎭 ${player.name} è il Master.`, 'master');
        break;
      }
      case 'master_release': {
        if (!s.master) throw 'Nessun Master';
        if (!isMaster(this, player) && !player.isHost) throw 'Non puoi';
        if (s.phase !== 'lobby') throw 'Durante la partita il Master resta al tavolo';
        this.log(`🎭 ${s.master.name} lascia il ruolo di Master.`, 'sys');
        s.master = null;
        break;
      }
      case 'master_play': masterPlay(this, player, a); break;
      case 'master_enemy': if (!isMaster(this, player)) throw 'Solo il Master comanda i nemici'; masterEnemyAction(this, a); break;
      case 'master_say': masterSay(this, player, a); break;
      case 'master_arm': masterArm(this, player, a); break;
      case 'master_pass': masterPass(this, player); break;
      case 'master_stance': masterStance(this, player, a); break;
      case 'master_check': masterCheck(this, player, a); break;
      case 'master_adv': masterAdv(this, player, a); break;
      case 'master_inspire': masterInspire(this, player, a); break;
      case 'use_inspiration': useInspiration(this, player, a); break;
      case 'x_card': xCard(this, player); break;
      case 'master_clock': masterClock(this, player, a); break;
      case 'master_reward': masterReward(this, player, a); break;
      case 'master_secret': masterSecret(this, player, a); break;
      case 'master_notes': masterNotes(this, player, a); break;
      case 'master_recap': masterRecap(this, player, a); break;
      case 'master_discard': masterDiscard(this, player, a); break;
      case 'start_tutorial': {
        hostOnly();
        if (s.phase !== 'lobby' && s.phase !== 'ending' && s.phase !== 'gameover') throw 'Chiudi prima la partita in corso';
        this.clearTimers();
        this.mode = 'local';
        this.s = this.lobbyState();
        for (const t of TUTORIAL_HEROES) this.s.heroes.push(this.newHero(player, t));
        this.newCampaign({ tutorial: true });
        break;
      }
      case 'start': {
        hostOnly();
        if (s.phase !== 'lobby') throw 'Già iniziata';
        if (!s.heroes.length) throw 'Crea almeno un eroe';
        if (s.goal === 'master') {
          const m = s.master && this.players[s.master.pid];
          if (!m || !m.connected) throw 'Serve un Master: un giocatore deve scegliere «Diventa Master»';
          if (s.heroes.some((h) => h.owner === m.id)) throw 'Il Master non può guidare eroi';
          this.newCampaign();
          masterSetup(this);
          this.openMasterTurn('dawn');
        } else if (s.goal === 'abyss') newAbyss(this);
        else this.newCampaign();
        break;
      }
      case 'save': {
        hostOnly();
        if (s.phase === 'lobby') throw 'Niente da salvare';
        this.save(a.name || s.campaignName);
        break;
      }
      case 'load': {
        hostOnly();
        this.load(a.file);
        break;
      }
      case 'to_lobby': {
        hostOnly();
        this.clearTimers();
        const heroes = s.phase === 'gameover' || s.phase === 'ending' ? [] : [];
        const keepMaster = s.goal === 'master' && s.master ? { pid: s.master.pid, name: s.master.name } : null;
        const keepStance = s.masterStance;
        this.s = this.lobbyState();
        if (keepStance) this.s.masterStance = keepStance;
        this.s.heroes = heroes;
        this.s.master = keepMaster;
        this.log('Ritorno alla lobby.', 'sys');
        break;
      }
      // ---- gestione eroi ----
      case 'equip': this.equip(player, a); break;
      case 'unequip': this.unequip(player, a); break;
      case 'use_item': this.useItem(player, a); break;
      case 'discard': {
        if (s.phase === 'combat') throw 'Non in battaglia';
        s.bag = s.bag.filter((i) => i.uid !== a.uid); break;
      }
      case 'choose_talent': {
        const h = this.ownHero(player, a.heroId);
        const opts = h.pendingTalents[0];
        if (!opts || !opts.includes(a.talent)) throw 'Talento non disponibile';
        h.talents.push(a.talent); h.pendingTalents.shift();
        this.log(`${h.name} apprende il talento ${TALENTS[a.talent].name}.`, 'good');
        break;
      }
      case 'choose_sub': {
        const h = this.ownHero(player, a.heroId);
        if (h.level < 3 || h.sub) throw 'Non disponibile';
        const sub = CLASSES[h.cls].subclasses.find((x) => x.id === a.sub);
        if (!sub) throw 'Sottoclasse sconosciuta';
        h.sub = sub.id; h.pendingSub = false;
        this.log(`${h.name} intraprende la via: ${sub.name}.`, 'good');
        break;
      }
      case 'choose_job': {
        const h = this.ownHero(player, a.heroId);
        if (!s.crystals) throw 'Serve un Cristallo risvegliato';
        if (!CLASSES[a.job] || a.job === h.cls) throw 'Mestiere non valido';
        if (s.phase === 'combat') throw 'Non in battaglia';
        h.job = a.job;
        this.log(`${h.name} apprende il mestiere secondario: ${CLASSES[a.job].name}.`, 'good');
        break;
      }
      case 'set_row': {
        const h = this.ownHero(player, a.heroId);
        if (s.phase === 'combat') throw 'Usa il comando in battaglia';
        h.row = a.row ? 1 : 0; break;
      }
      // ---- viaggio ----
      case 'travel_roll': this.travelRoll(player); break;
      case 'travel_assign': this.travelAssign(player, a); break;
      case 'travel_unassign': this.travelUnassign(player, a); break;
      case 'travel_confirm': this.travelConfirm(player); break;
      case 'move': this.move(player, a); break;
      case 'end_turn': case 'end_day': this.endTurn(player); break;
      // ---- eventi e voti ----
      case 'vote': this.vote(player, a.idx); break;
      case 'force_vote': {
        // chiude il voto chi gioca l'eroe di turno; senza un turno in corso, l'host
        const act = this.activeHero();
        if (act ? !this.canControl(player, act) : !player.isHost) throw act ? `Decide chi gioca ${act.name}, di turno ora` : "Solo l'host può farlo";
        this.resolveVote(true); break;
      }
      case 'roll_check': this.rollCheck(player, a.heroId); break;
      case 'reroll': this.reroll(); break;
      case 'accept_roll': this.acceptRoll(); break;
      case 'event_continue': this.eventContinue(); break;
      // ---- città ----
      case 'town': this.townService(player, a); break;
      case 'buy': this.buy(a.uid); break;
      case 'sell': this.sell(a.uid); break;
      case 'leave_town': if (s.phase !== 'town') throw 'Non sei in città'; s.town = null; s.phase = 'map'; break;
      case 'camp_continue': if (s.phase !== 'camp' || !s.camp?.result) throw 'Non ancora'; s.camp = null; s.phase = 'map'; break;
      // ---- combattimento ----
      case 'combat': heroAction(this, player, a); break;
      case 'combat_continue': this.combatContinue(); break;
      // ---- capitoli ----
      case 'chapter_continue': this.chapterContinue(); break;
      default: throw 'Azione sconosciuta: ' + a.type;
    }
    if (s.phase !== 'lobby' && s.phase !== 'gameover' && s.phase !== 'ending' && s.threat >= 100) this.gameOver('La Cenere Marea ha sommerso Vael.');
    // Abisso: finita una stanza (battaglia, bottega, prova, fonte) si scende al piano successivo
    if (this.s.endless && this.s.phase === 'map') nextFloor(this);
    // il Master ha giocato la sua carta di reazione e la scena è finita: tocca al prossimo eroe
    if (this.s.phase === 'map' && this.s.travel?.stage === 'master' && this.s.travel.masterUsed) this.endMasterTurn();
    this.changed();
  }

  ownHero(player, id) {
    const h = this.hero(id);
    if (!this.canControl(player, h)) throw 'Non controlli questo eroe';
    return h;
  }

  // ---------------- inventario ----------------
  equip(player, { heroId, uid }) {
    const s = this.s;
    if (s.phase === 'combat') throw 'Non durante la battaglia';
    const h = this.ownHero(player, heroId);
    const idx = s.bag.findIndex((i) => i.uid === uid);
    if (idx < 0) throw 'Oggetto non trovato';
    const it = s.bag[idx], d = ITEMS[it.base];
    if (d.slot === 'use') throw 'Non è equipaggiabile';
    let slot = d.slot;
    if (slot === 'acc') slot = !h.equip.acc1 ? 'acc1' : !h.equip.acc2 ? 'acc2' : 'acc1';
    s.bag.splice(idx, 1);
    if (h.equip[slot]) s.bag.push(h.equip[slot]);
    h.equip[slot] = it;
    this.clampHero(h);
  }
  unequip(player, { heroId, slot }) {
    const s = this.s;
    if (s.phase === 'combat') throw 'Non durante la battaglia';
    const h = this.ownHero(player, heroId);
    if (!SLOTS.includes(slot) || !h.equip[slot]) throw 'Slot vuoto';
    s.bag.push(h.equip[slot]); delete h.equip[slot];
    this.clampHero(h);
  }
  clampHero(h) { const d = heroDerived(h, this.s); h.hp = Math.min(h.hp, d.maxHp); h.mp = Math.min(h.mp, d.maxMp); }
  useItem(player, { heroId, uid }) {
    const s = this.s;
    if (s.phase === 'combat') throw 'Usa gli oggetti dal menu di battaglia';
    const idx = s.bag.findIndex((i) => i.uid === uid);
    if (idx < 0) throw 'Oggetto non trovato';
    const it = s.bag[idx], d = ITEMS[it.base];
    if (!d.use) throw 'Non utilizzabile';
    if (d.use.bomb) throw 'Si usa in battaglia';
    if (d.use.threat) {
      s.threat = Math.max(0, s.threat + d.use.threat);
      this.log(`L'Olio di Lume brucia nella notte: Cenere Marea ${d.use.threat}.`, 'good');
    } else {
      const h = this.hero(heroId);
      if (!h) throw 'Eroe non valido';
      const dd = heroDerived(h, s);
      if (d.use.revive) { if (h.alive) throw 'È già in vita'; h.alive = true; h.hp = Math.round(dd.maxHp * d.use.revive); }
      else {
        if (!h.alive) throw 'Eroe caduto';
        if (d.use.heal) h.hp = Math.min(dd.maxHp, h.hp + d.use.heal);
        if (d.use.mp) h.mp = Math.min(dd.maxMp, h.mp + d.use.mp);
      }
      this.log(`${h.name} usa ${d.name}.`, 'info');
    }
    s.bag.splice(idx, 1);
  }

  // ---------------- viaggio a giornate ----------------
  requireTravel(stage) {
    if (this.s.phase !== 'map') throw 'Non sei sulla mappa';
    if (stage && this.s.travel.stage !== stage) throw 'Non è il momento';
  }
  requireActive(player) {
    const h = this.activeHero();
    if (!h) throw 'Nessun eroe di turno';
    if (!this.canControl(player, h)) throw `È il turno di ${h.name}: deve giocarlo chi lo controlla`;
    return h;
  }
  // 1) l'eroe di turno tira il suo dado
  travelRoll(player) {
    this.requireTravel('roll');
    const h = this.requireActive(player);
    const t = this.s.travel;
    t.die = { heroId: h.id, v: this.rng.d(6), face: CLASSES[h.cls].journey, assign: null };
    t.rollId++;
    t.stage = 'assign';
    this.log(`🎲 ${h.name} tira il dado del cammino: ${t.die.v}.`, 'info');
  }
  // 2) sceglie come usarlo (riselezionare lo stesso uso lo toglie, insieme al +1 di specialità)
  travelAssign(player, { face }) {
    this.requireTravel('assign');
    this.requireActive(player);
    if (!JOURNEY[face]) throw 'Uso non valido';
    const die = this.s.travel.die;
    die.assign = die.assign === face ? null : face;
  }
  travelUnassign(player) {
    this.requireTravel('assign');
    this.requireActive(player);
    this.s.travel.die.assign = null;
  }
  // 3) conferma: applica l'effetto e passa al movimento
  travelConfirm(player) {
    this.requireTravel('assign');
    const h = this.requireActive(player);
    const s = this.s, t = s.travel, die = t.die;
    if (!die.assign) throw 'Scegli prima come usare il dado';
    const v = Math.min(7, die.v + (die.assign === die.face ? 1 : 0));
    const tile = s.map.tiles[hkey(h.pos.q, h.pos.r)];
    // ogni eroe viaggia da solo: il Cammino vale il dado + 4 passi, gli altri usi lasciano comunque 3 passi
    let steps = 3, note = '';
    if (die.assign === 'passi') { steps = v + 4; note = `${h.name} si mette in cammino`; }
    if (die.assign === 'foraggio') { const r = v >= 5 ? 3 : v >= 3 ? 2 : 1; s.rations += r; note = `${h.name} raccoglie ${r} razioni`; }
    if (die.assign === 'vedetta') { t.vedetta += v; if (v >= 5) { t.wide = true; reveal(s.map, h.pos.q, h.pos.r, 3); } note = `${h.name} fa la guardia (${v})`; if (s.master) spotTraps(this, h, v); }
    if (die.assign === 'ricerca') {
      if (tile.searched) note = `${h.name} non trova altro qui`;
      else if (v >= 5) { const it = this.randomLoot('any'); s.bag.push(it); note = `${h.name} trova: ${this.itemLabel(it)}`; tile.searched = true; }
      else if (v >= 3) { const g = this.rng.int(6, 15) * s.act; s.gold += g; note = `${h.name} trova ${g} oro`; tile.searched = true; }
      else note = `${h.name} non trova nulla`;
    }
    const mod = s.stepMods?.[h.id];
    if (mod) { steps = Math.max(0, steps + mod); delete s.stepMods[h.id]; note += mod > 0 ? ` (+${mod} dal Master)` : ` (${mod} dal Master)`; }
    t.steps = steps; t.stage = 'move';
    this.log(`${note}. Passi: ${steps}.`, 'info');
  }
  // 4) l'eroe di turno si muove
  move(player, { q, r }) {
    this.requireTravel('move');
    const h = this.requireActive(player);
    const s = this.s, t = s.travel;
    if (t.steps <= 0) throw 'Nessun passo rimasto: termina il turno';
    const path = findPath(s.map, h.pos, { q, r }, t.steps);
    if (!path || !path.length) throw 'Destinazione irraggiungibile';
    for (const step of path) {
      h.pos = { q: step.q, r: step.r };
      s.party = { ...h.pos };
      t.steps--;
      const tile = s.map.tiles[hkey(step.q, step.r)];
      tile.vis = true;
      reveal(s.map, step.q, step.r, t.wide ? 3 : 2);
      if (s.master && triggerTrap(this, h, step.q, step.r)) return;
      if (s.master) trapHints(this, h);
      if (tile.poi && !tile.poi.done) {
        if (this.triggerPoi(tile)) return;
      }
      // incontri casuali (stile JRPG): combattono gli eroi vicini
      const bd = BIOMES[tile.b];
      if (bd.danger && !tile.poi && !s.tutorial && !s.master) {
        // ogni eroe cammina da solo: la probabilità si divide tra gli eroi, così gli incontri restano quelli di un gruppo unito
        const p = Math.max(2, ((bd.danger + s.threat / 5 + (tile.cor ? 12 : 0)) * 0.3 - t.vedetta * 1.2)) / 100 / Math.max(1, this.aliveHeroes().length);
        if (this.rng.chance(p)) {
          this.log(`Un'imboscata colpisce ${h.name} lungo il cammino!`, 'bad');
          s.afterCombat = 'map';
          startCombat(this, 'random');
          return;
        }
      }
    }
  }
  // 5) fine del turno: tocca al prossimo eroe; dopo l'ultimo cala la notte
  endTurn(player) {
    this.requireTravel();
    if (this.s.travel.stage === 'master' || this.s.travel.stage === 'dawn') {
      if (!isMaster(this, player) && !player.isHost) throw 'Tocca al Master';
      return this.endMasterTurn();
    }
    const h = this.activeHero();
    if (h && h.alive && !this.canControl(player, h) && !player.isHost) throw `È il turno di ${h.name}`;
    this.advanceTurn();
  }
  advanceTurn() {
    const s = this.s, t = s.travel;
    // modalità Master: finito il turno di un eroe, il Master può reagire con una carta
    if (s.master && t.stage !== 'master' && this.openMasterTurn('master')) return;
    if (t.order[t.cur]) t.done.push(t.order[t.cur]);
    do { t.cur++; } while (t.cur < t.order.length && !this.hero(t.order[t.cur])?.alive);
    if (t.cur >= t.order.length) return this.nightfall();
    Object.assign(t, { stage: 'roll', die: null, steps: 0, wide: false });
    this.syncFocus();
    this.log(`➜ Tocca a ${this.activeHero().name}.`, 'sys');
  }
  nightfall() {
    const s = this.s;
    // razioni
    const alive = this.aliveHeroes();
    let starving = 0;
    for (const h of alive) {
      if (s.rations > 0) s.rations--;
      else { starving++; const d = heroDerived(h, s); h.hp = Math.max(1, h.hp - Math.round(d.maxHp * 0.15)); }
      const d = heroDerived(h, s);
      h.mp = Math.min(d.maxMp, h.mp + Math.round(d.maxMp * 0.1));
    }
    if (starving) this.log(`${starving} eroi patiscono la fame (−15% PV).`, 'bad');
    // minaccia
    const inc = s.tutorial ? 2 : ACTS[s.act].threatRate + Math.floor(s.day / 12);
    s.threat = Math.min(100, s.threat + inc);
    this.spreadCorruption();
    s.day++;
    this.log(`Cala la notte. La Cenere Marea avanza (+${inc}%).`, 'threat');
    const ved = s.travel.vedetta || 0;
    s.travel = this.newDayTravel(s.travel);
    this.syncFocus();
    if (!alive.length || s.threat >= 100) return;
    this.log(`Giorno ${s.day}: apre il cammino ${this.activeHero().name}, il più rapido.`, 'info');
    if (s.day % 5 === 0) this.autosave();
    // con il Master Avversario non ci sono agguati notturni casuali: i combattimenti li propone lui.
    // Con il Master Alleato la notte resta pericolosa come nella campagna classica.
    if (s.master) { masterDawn(this); s.master.inspToday = 0; }
    const ambushes = !s.tutorial && (!s.master || stanceOf(s).nightAmbush);
    const ambushed = ambushes && this.nightAmbush(alive, ved);
    // se la notte finisce in battaglia, il Master salta l'alba di oggi
    if (s.master && !ambushed) this.openMasterTurn('dawn');
  }
  // agguato notturno: colpisce l'eroe nella posizione più esposta. true = è scattato
  nightAmbush(alive, ved) {
    const s = this.s;
    const exposed = alive.map((h) => {
      const tile = s.map.tiles[hkey(h.pos.q, h.pos.r)];
      const bd = BIOMES[tile.b];
      return { h, p: tile.poi || !bd.danger ? 0 : Math.max(0, (bd.danger + s.threat / 4 + (tile.cor ? 10 : 0)) * 0.6 - ved * 2) / 100 };
    }).sort((a, b) => b.p - a.p)[0];
    if (exposed && exposed.p > 0 && this.rng.chance(exposed.p)) {
      this.log(`Agguato nella notte contro ${exposed.h.name}!`, 'bad');
      s.party = { ...exposed.h.pos };
      s.afterCombat = 'map';
      startCombat(this, 'random', { ambush: true });
      return true;
    }
    return false;
  }
  // ---- turno del Master (modalità Master) ----
  // stage 'master' = reazione dopo un eroe (una carta); 'dawn' = alba (Terreno, Imprevisti, trappole)
  openMasterTurn(stage) {
    const s = this.s, t = s.travel;
    if (!s.master || !masterCanAct(this)) return false;
    t.stage = stage;
    t.masterFor = stage === 'master' ? t.order[t.cur] : null;
    t.masterUsed = false;
    t.masterMs = stage === 'dawn' ? MASTER.dawnMs : MASTER.reactMs;
    t.masterKey = this.mkey = (this.mkey || 0) + 1;
    this.log(stage === 'dawn' ? '🎭 L\'alba è del Master: prepara la giornata.' : `🎭 Tocca al Master: reagisce al cammino di ${this.hero(t.masterFor)?.name || 'un eroe'}.`, 'master');
    this.armMasterTimer();
    return true;
  }
  // se il Master non decide in tempo, passa da solo (la partita non resta mai ferma)
  armMasterTimer() {
    const t = this.s.travel, key = t.masterKey;
    this.timer(() => {
      const tt = this.s.travel;
      if (tt?.masterKey !== key || (tt.stage !== 'master' && tt.stage !== 'dawn') || this.s.phase !== 'map' || tt.masterUsed) return;
      this.log('🎭 Il tempo del Master è scaduto.', 'master');
      this.endMasterTurn();
      this.changed();
    }, t.masterMs || MASTER.reactMs);
  }
  endMasterTurn() {
    const t = this.s.travel;
    if (t.stage === 'dawn') { t.stage = 'roll'; this.syncFocus(); return; }
    if (t.stage === 'master') this.advanceTurn();
  }

  spreadCorruption() {
    const s = this.s;
    const tiles = Object.values(s.map.tiles).filter((t) => !BIOMES[t.b].blocked);
    const target = Math.floor(tiles.length * 0.55 * s.threat / 100);
    let cur = tiles.filter((t) => t.cor).length;
    const beacons = tiles.filter((t) => t.poi?.t === 'beacon' && t.poi.lit);
    const safe = (t) => beacons.some((b) => hexDist(b, t) <= 2) || (t.poi && ['town', 'boss'].includes(t.poi.t)) || s.heroes.some((h) => h.pos && h.pos.q === t.q && h.pos.r === t.r);
    let guard = 0;
    while (cur < target && guard++ < 200) {
      const front = tiles.filter((t) => !t.cor && !safe(t) && (tiles.some((o) => o.cor && hexDist(o, t) === 1) || t.x >= s.map.w - 2));
      if (!front.length) break;
      // la cenere arriva da est
      const pick = this.rng.weighted(front.map((t) => [t, 1 + t.x / 4]));
      pick.cor = true; cur++;
    }
    s.map.v++;
  }

  // ---------------- punti d'interesse ----------------
  triggerPoi(tile) {
    const s = this.s, poi = tile.poi;
    switch (poi.t) {
      case 'town': case 'merchant': this.enterTown(tile); return true;
      case 'camp':
        if (poi.usedDay === s.day) return false;
        poi.usedDay = s.day; this.enterCamp(tile); return true;
      case 'beacon': if (poi.lit) return false; this.startEvent('faro', tile); return true;
      case 'crystal': this.startEvent('cristallo', tile); return true;
      case 'shrine': this.startEvent('santuario', tile); return true;
      case 'den': this.startEvent('covo', tile); return true;
      case 'event': this.startEvent(poi.id, tile); return true;
      case 'story': this.startEvent(poi.id, tile); return true;
      case 'boss': {
        const missing = this.story().nodes.filter((n) => !Object.values(s.map.tiles).find((t) => t.poi?.id === n.id)?.poi.done);
        if (missing.length) {
          this.log(`${poi.name}: un sigillo di cenere vi respinge. Completate prima la storia di questo atto (★).`, 'bad');
          return false;
        }
        // lo scontro finale si combatte tutti insieme: in battaglia entrano gli eroi entro 3 caselle
        const far = this.aliveHeroes().filter((h) => hexDist(h.pos, tile) > 3);
        if (far.length) {
          this.log(`${poi.name}: radunate il gruppo prima dello scontro finale (entro 3 caselle). Mancano: ${far.map((h) => h.name).join(', ')}.`, 'bad');
          return false;
        }
        this.startEvent(this.story().boss(s.flags), tile);
        return true;
      }
    }
    return false;
  }

  // ---------------- eventi ----------------
  startEvent(id, tile, at = null) {
    const s = this.s, ev = allEvents(id, this.s);
    if (!ev) throw 'Evento sconosciuto ' + id;
    const act = this.activeHero();
    // at = eroe scelto dal Master: partecipano lui e i compagni entro 2 caselle
    const where = tile || at?.pos;
    const present = where ? this.heroesNear(where, 2).map((h) => h.id) : this.aliveHeroes().map((h) => h.id);
    const subject = (at?.alive ? at : null) || (tile && act?.alive ? act : null) || this.rng.pick(this.aliveHeroes()) || s.heroes[0];
    if (!present.includes(subject.id)) present.push(subject.id);
    s.event = {
      present,
      id, title: ev.title, art: ev.art, story: !!ev.story, tile: tile ? hkey(tile.q, tile.r) : null,
      subject: subject?.id, text: this.fmt(ev.text, subject), stage: 'choose', roll: null, result: null, chosen: null,
      opts: ev.opts.map((o) => ({ text: this.fmt(o.text, subject), check: o.check || null, locked: this.reqFail(o.req) })),
    };
    s.phase = 'event';
    s.vote = { kind: 'event', n: ev.opts.length, votes: {} };
    this.log(`📜 ${ev.title}`, 'event');
    this.tryResolveVote();
  }
  fmt(text, hero) { return String(text).replaceAll('{eroe}', hero ? hero.name : 'qualcuno'); }
  reqFail(req) {
    if (!req) return null;
    const s = this.s;
    if (req.rations && s.rations < req.rations) return `Servono ${req.rations} razioni`;
    if (req.gold && s.gold < req.gold) return `Servono ${req.gold} oro`;
    if (req.item && !s.bag.some((i) => i.base === req.item)) return `Serve: ${ITEMS[req.item].name}`;
    if (req.flag && !s.flags[req.flag]) return 'Non avete i mezzi per farlo';
    if (req.rep && (s.rep[req.rep[0]] || 0) < req.rep[1]) return `Reputazione insufficiente: ${FACTIONS[req.rep[0]].name}`;
    return null;
  }
  vote(player, idx) {
    const s = this.s, v = s.vote;
    if (!v) throw 'Nessuna votazione in corso';
    if (!Number.isInteger(idx) || idx < 0 || idx >= v.n) throw 'Scelta non valida';
    if (v.kind === 'event' && s.event.opts[idx].locked) throw s.event.opts[idx].locked;
    if (v.kind === 'mythic' && !s.mythicOpts[idx].ok) throw 'Sentiero non disponibile';
    if (isMaster(this, player)) throw 'Il Master non vota: decide il gruppo';
    v.votes[player.id] = idx;
    this.tryResolveVote();
  }
  tryResolveVote() {
    const v = this.s.vote;
    if (!v) return;
    const voters = this.voters();
    if (voters.length && voters.every((p) => p.id in v.votes)) this.resolveVote(false);
  }
  resolveVote(force) {
    const s = this.s, v = s.vote;
    if (!v) throw 'Nessuna votazione';
    const counts = new Array(v.n).fill(0);
    for (const i of Object.values(v.votes)) counts[i]++;
    let best = Math.max(...counts);
    if (best === 0) {
      if (!force) return;
      // nessun voto: prima opzione disponibile
      const first = v.kind === 'event' ? s.event.opts.findIndex((o) => !o.locked) : v.kind === 'mythic' ? s.mythicOpts.findIndex((o) => o.ok) : 0;
      counts[Math.max(0, first)] = 1; best = 1;
    }
    const tied = counts.map((c, i) => [c, i]).filter(([c]) => c === best).map(([, i]) => i);
    const hostVote = v.votes[this.host()?.id];
    const choice = tied.includes(hostVote) ? hostVote : tied[0];
    s.vote = null;
    if (v.kind === 'event') this.chooseOption(choice);
    else if (v.kind === 'mythic') this.chooseMythic(choice);
    else if (v.kind === 'camp') this.resolveCamp(choice);
    else if (v.kind === 'door') chooseDoor(this, choice);
  }
  chooseOption(idx) {
    const s = this.s, e = s.event, def = allEvents(e.id, s).opts[idx];
    e.chosen = idx;
    this.log(`Il gruppo sceglie: «${e.opts[idx].text}»`, 'event');
    if (def.check) {
      e.stage = 'roll';
      e.check = { stat: def.check.stat, dc: def.check.dc };
    } else {
      const subject = this.hero(e.subject);
      this.finishOption(def.res, def.fx || [], subject, null);
    }
  }
  rollCheck(player, heroId) {
    const s = this.s, e = s.event;
    if (s.phase !== 'event' || e.stage !== 'roll') throw 'Nessuna prova in corso';
    const h = this.hero(heroId);
    if (!h || !h.alive) throw 'Eroe non valido';
    if (e.present && !e.present.includes(h.id)) throw `${h.name} è troppo lontano da qui`;
    if (!this.canControl(player, h)) throw 'Solo il giocatore che controlla questo eroe può tirare';
    this.doRoll(h);
  }
  doRoll(h) {
    const s = this.s, e = s.event;
    let nat = this.rng.d(20);
    // vantaggio/svantaggio (Master) e Ispirazione (dell'eroe che tira): si compensano come in D&D
    const adv = Math.sign((e.adv || 0) + (e.insp === h.id ? 1 : 0));
    let dice = null;
    if (adv) { const b = this.rng.d(20); dice = [nat, b]; nat = adv > 0 ? Math.max(nat, b) : Math.min(nat, b); }
    // nel tutorial il primo tiro fallisce e il ritiro riesce, per mostrare le Scintille del Fato
    if (s.tutorial && !s.flags.tut_rig) { nat = 3; s.flags.tut_rig = 1; }
    else if (s.tutorial && s.flags.tut_rig === 1 && e.roll?.heroId === h.id) { nat = Math.max(nat, 16); s.flags.tut_rig = 2; }
    const bonus = checkBonus(h, e.check.stat, s);
    const total = nat + bonus;
    const success = nat === 20 || (nat !== 1 && total >= e.check.dc);
    e.roll = { heroId: h.id, name: h.name, nat, bonus, total, dc: e.check.dc, stat: e.check.stat, success, id: ++s.rollSeq, rerolls: (e.roll?.rerolls || 0), adv, dice };
    e.stage = 'rolled';
    this.log(`🎲 ${h.name} tira ${STAT_NAMES[e.check.stat]}: ${nat} ${bonus >= 0 ? '+' : '−'} ${Math.abs(bonus)} = ${total} contro CD ${e.check.dc}${dice ? ` (${adv > 0 ? 'vantaggio' : 'svantaggio'}: ${dice.join(' e ')})` : ''} — ${success ? 'SUCCESSO' : 'FALLIMENTO'}${nat === 20 ? ' (critico!)' : nat === 1 ? ' (disastro!)' : ''}`, success ? 'good' : 'bad');
  }
  reroll() {
    const s = this.s, e = s.event;
    if (s.phase !== 'event' || e.stage !== 'rolled' || e.roll.success) throw 'Niente da ritirare';
    if (s.fate < 1) throw 'Nessuna Scintilla del Fato';
    s.fate--;
    const h = this.hero(e.roll.heroId);
    const rr = e.roll.rerolls + 1;
    this.log(`✨ Una Scintilla del Fato brucia: ${h.name} ritira il dado!`, 'fate');
    this.doRoll(h);
    e.roll.rerolls = rr;
  }
  acceptRoll() {
    const s = this.s, e = s.event;
    if (s.phase !== 'event' || e.stage !== 'rolled') throw 'Nessun tiro da accettare';
    const def = allEvents(e.id, s).opts[e.chosen];
    const h = this.hero(e.roll.heroId);
    const out = e.roll.success ? def.ok : def.ko;
    this.finishOption(out.text, out.fx || [], h, e.roll.success);
  }
  finishOption(text, fx, hero, success) {
    const s = this.s, e = s.event;
    this.scope = e.present || null;
    let res;
    try { res = this.applyFx(fx, hero); } finally { this.scope = null; }
    e.stage = 'result';
    e.result = { text: this.fmt(text || '', hero), success, gains: res.gains };
    e.pending = res;
  }
  eventContinue() {
    const s = this.s, e = s.event;
    if (s.phase !== 'event' || e.stage !== 'result') throw 'Non ancora';
    const p = e.pending || {};
    const tile = e.tile ? s.map.tiles[e.tile] : null;
    if (tile?.poi && !p.keep && !p.boss) {
      tile.poi.done = true;
      if (tile.poi.t === 'story') {
        const left = this.story().nodes.filter((n) => !Object.values(s.map.tiles).find((t) => t.poi?.id === n.id)?.poi.done);
        if (!left.length) { reveal(s.map, s.map.boss.q, s.map.boss.r, 1); this.log(`★ La via per ${s.map.tiles[hkey(s.map.boss.q, s.map.boss.r)].poi.name} è aperta.`, 'title'); }
      }
    }
    s.event = null;
    s.phase = 'map';
    if (p.boss) { s.afterCombat = 'map'; startCombat(this, [p.boss], { boss: true, onWin: [['endact']] }); return; }
    if (p.combat) { s.afterCombat = 'map'; startCombat(this, p.combat); return; }
    if (p.shop) { this.enterTown(null, p.shop); return; }
    if (p.endact) { this.endAct(); return; }
  }

  applyFx(fx, roller) {
    const s = this.s, rng = this.rng;
    const out = { gains: [] };
    const who = (w) => {
      const alive = this.aliveHeroes().filter((h) => !this.scope || this.scope.includes(h.id));
      if (w === 'all') return alive;
      if (w === 'random') return [rng.pick(alive)].filter(Boolean);
      if (w === 'weakest') return [...alive].sort((a, b) => a.hp - b.hp).slice(0, 1);
      return [roller && roller.alive ? roller : rng.pick(alive)].filter(Boolean);
    };
    const actMul = 1 + 0.6 * (s.act - 1);
    for (const [type, v, w, x] of fx) {
      switch (type) {
        case 'gold': { const g = v > 0 ? Math.round(v * actMul * (s.mythic === 'sale' ? 1.25 : 1)) : v; s.gold = Math.max(0, s.gold + g); out.gains.push(`${g > 0 ? '+' : ''}${g} oro`); break; }
        case 'hp': case 'mp': {
          for (const h of who(w || (v < 0 ? 'roller' : 'all'))) {
            const d = heroDerived(h, s);
            const max = type === 'hp' ? d.maxHp : d.maxMp;
            const delta = Math.round(max * v / 100);
            if (type === 'hp') h.hp = Math.max(1, Math.min(max, h.hp + delta)); else h.mp = Math.max(0, Math.min(max, h.mp + delta));
            out.gains.push(`${h.name} ${delta >= 0 ? '+' : ''}${delta} ${type === 'hp' ? 'PV' : 'PM'}`);
          }
          break;
        }
        case 'item': {
          const it = v === 'random' ? this.randomLoot('any') : v === 'rare' ? this.randomLoot('rare') : this.makeItem(v);
          s.bag.push(it); out.gains.push(`Ottenuto: ${this.itemLabel(it)}`); break;
        }
        case 'useitem': { const i = s.bag.findIndex((it) => it.base === v); if (i >= 0) { s.bag.splice(i, 1); out.gains.push(`Usato: ${ITEMS[v].name}`); } break; }
        case 'fate': { const f = Math.max(0, Math.min(s.fateMax, s.fate + v)); out.gains.push(`${v > 0 ? '+' : ''}${v} Scintille del Fato`); s.fate = f; break; }
        case 'threat': if (s.endless) break; s.threat = Math.max(0, Math.min(100, s.threat + v)); out.gains.push(`Cenere Marea ${v > 0 ? '+' : ''}${v}%`); break;
        case 'rations': s.rations = Math.max(0, s.rations + v); out.gains.push(`${v > 0 ? '+' : ''}${v} razioni`); break;
        case 'xp': { const ups = this.grantXp(Math.round(v * actMul)); out.gains.push(`+${Math.round(v * actMul)} XP al gruppo`, ...ups); break; }
        case 'flag': s.flags[v] = true; break;
        case 'rep': s.rep[v] = (s.rep[v] || 0) + w; out.gains.push(`${FACTIONS[v].name} ${w > 0 ? '+' : ''}${w}`); break;
        case 'moral': s.moral[v] = (s.moral[v] || 0) + w; out.gains.push(`${MYTHIC[v].icon} ${MYTHIC[v].name.replace(/^Sentiero (della |del )?/, '')} ${w > 0 ? '+' : ''}${w}`); break;
        case 'combat': out.combat = v; break;
        case 'boss': out.boss = v; break;
        case 'shop': out.shop = v; break;
        case 'keep': out.keep = true; break;
        case 'endact': out.endact = true; break;
        case 'transform': {
          for (const h of who(w)) {
            if (h.transforms.includes(v)) { this.grantXp(20); continue; }
            h.transforms.push(v); this.clampHero(h);
            out.gains.push(`${h.name}: ${TRANSFORMS[v].name}!`);
            this.chron(`${h.name} fu segnato: ${TRANSFORMS[v].name}.`);
          }
          break;
        }
        case 'trait': for (const h of who(w)) if (!h.traits.includes(v)) { h.traits.push(v); out.gains.push(`${h.name} diventa ${TRAITS[v].name}`); } break;
        case 'stat': for (const h of who(x)) { h.bonusStats[v] = (h.bonusStats[v] || 0) + w; out.gains.push(`${h.name} ${STAT_NAMES[v]} ${w > 0 ? '+' : ''}${w}`); this.clampHero(h); } break;
        case 'reveal': reveal(s.map, s.party.q, s.party.r, v); out.gains.push('La mappa si rivela'); break;
        case 'crystal': s.crystals++; out.gains.push('Cristallo risvegliato: mestieri secondari disponibili (scheda eroe)'); this.chron('Risvegliarono un Cristallo Spento.'); break;
        case 'beacon': {
          const t = s.event?.tile ? s.map.tiles[s.event.tile] : null;
          if (t?.poi) t.poi.lit = true;
          s.threat = Math.max(0, s.threat - 12);
          for (const o of Object.values(s.map.tiles)) if (t && hexDist(o, t) <= 3) o.cor = false;
          s.map.v++;
          out.gains.push('Faro acceso! Cenere Marea −12%');
          this.chron('Riaccesero un faro.');
          break;
        }
        case 'bond': {
          const a = this.aliveHeroes();
          if (a.length >= 2) {
            const [h1, h2] = rng.shuffle(a);
            if (!h1.bonds[h2.id]) { h1.bonds[h2.id] = h2.bonds[h1.id] = 'amici'; out.gains.push(`${h1.name} e ${h2.name} diventano amici`); }
          }
          break;
        }
        case 'allies': {
          for (const [f, flag] of [['lantern', 'ally_lantern'], ['salt', 'ally_salt'], ['moth', 'ally_moth']]) {
            if ((s.rep[f] || 0) >= 3 || (f === 'moth' && s.flags.a2_pact)) { s.flags[flag] = true; out.gains.push(`${FACTIONS[f].icon} ${FACTIONS[f].name} si unisce all'assalto`); }
          }
          if (!out.gains.length) out.gains.push('Nessuna fazione risponde. Siete soli.');
          break;
        }
        case 'chron': this.chron(v); break;
        case 'inspire': for (const h of who('roller')) if (!h.inspired) { h.inspired = true; out.gains.push(`${h.name} riceve l'Ispirazione`); } break;
      }
    }
    for (const g of out.gains) this.log('  · ' + g, 'gain');
    return out;
  }

  // ---------------- città ----------------
  enterTown(tile, shopKind) {
    const s = this.s;
    const poi = tile?.poi;
    let services, name;
    if (shopKind === 'abisso') { services = ['locanda', 'cappella', 'bottega', 'fabbro']; name = "Mercante dell'Abisso"; }
    else if (shopKind) { services = ['bottega']; name = shopKind === 'ombra' ? 'Banco del Mercante d\'Ombra' : 'Zattera dei Contrabbandieri'; }
    else if (poi.t === 'merchant') { services = ['bottega', 'voci']; name = poi.name; }
    else { services = ['locanda', 'cappella', 'bottega', 'fabbro', 'voci']; name = poi.name; }
    if (poi && (!poi.stock || poi.stockAct !== s.act || poi.stockDay < s.day - 6)) { poi.stock = this.shopStock(poi.t); poi.stockAct = s.act; poi.stockDay = s.day; }
    s.town = { name, services, tile: tile ? hkey(tile.q, tile.r) : null, stock: poi ? null : this.shopStock(shopKind), rumors: false };
    s.phase = 'town';
    this.log(`🏘 ${name}`, 'event');
  }
  stock() { const t = this.s.town; return t.tile ? this.s.map.tiles[t.tile].poi.stock : t.stock; }
  townService(player, a) {
    const s = this.s, t = s.town;
    if (s.phase !== 'town') throw 'Non sei in città';
    if (!t.services.includes(a.svc) && a.svc !== 'razioni') throw 'Servizio non disponibile';
    const pay = (n) => { if (s.gold < n) throw `Servono ${n} oro`; s.gold -= n; };
    switch (a.svc) {
      case 'locanda': {
        pay(8 * s.act);
        const guests = this.heroesNear(s.party, 1);
        for (const h of guests) { const d = heroDerived(h, s); h.hp = d.maxHp; h.mp = d.maxMp; }
        this.log(`Una notte alla locanda: ${guests.map((h) => h.name).join(', ')} si ristorano. (Salvataggio automatico)`, 'good');
        this.autosave();
        break;
      }
      case 'cappella': {
        const h = this.hero(a.heroId);
        if (!h || h.alive) throw 'Nessun eroe caduto selezionato';
        pay(25 * s.act);
        h.alive = true; h.hp = Math.round(heroDerived(h, s).maxHp * 0.5); h.pos = { ...s.party };
        this.log(`Le campane suonano: ${h.name} torna tra i vivi.`, 'good');
        break;
      }
      case 'fabbro': {
        const h = this.ownHero(player, a.heroId);
        const it = h.equip[a.slot];
        if (!it) throw 'Slot vuoto';
        if (it.affixes.length >= 3) throw 'Già al massimo';
        const cost = 30 * s.act * (it.affixes.length + 1);
        pay(cost);
        const opts = Object.keys(AFFIXES).filter((x) => !it.affixes.includes(x));
        it.affixes.push(this.rng.pick(opts));
        it.rarity = ['comune', 'raro', 'epico', 'mitico'][it.affixes.length];
        it.name = this.composeName(it);
        this.clampHero(h);
        this.log(`Il fabbro tempra ${it.name} per ${h.name}.`, 'good');
        break;
      }
      case 'voci': {
        if (t.rumors) throw 'Avete già ascoltato le voci';
        pay(5);
        t.rumors = true;
        reveal(s.map, s.party.q, s.party.r, 6);
        this.log('In taverna si parla di strade, fari e mostri: la mappa si rivela.', 'info');
        break;
      }
      case 'razioni': pay(10); s.rations += 4; this.log('Comprate 4 razioni.', 'info'); break;
    }
  }
  buy(uid) {
    const s = this.s;
    if (s.phase !== 'town') throw 'Non sei in città';
    const st = this.stock();
    const i = st.findIndex((x) => x.uid === uid);
    if (i < 0) throw 'Oggetto esaurito';
    const price = itemPrice(st[i]);
    if (s.gold < price) throw 'Oro insufficiente';
    s.gold -= price;
    s.bag.push(st.splice(i, 1)[0]);
  }
  sell(uid) {
    const s = this.s;
    if (s.phase !== 'town') throw 'Non sei in città';
    const i = s.bag.findIndex((x) => x.uid === uid);
    if (i < 0) throw 'Oggetto non trovato';
    s.gold += Math.max(1, Math.round(itemPrice(s.bag[i]) * 0.4));
    this.stock().push(s.bag.splice(i, 1)[0]);
  }

  // ---------------- accampamento ----------------
  enterCamp() {
    const s = this.s;
    const here = this.heroesNear(s.party, 1);
    for (const h of here) {
      const d = heroDerived(h, s);
      h.hp = Math.min(d.maxHp, h.hp + Math.round(d.maxHp * 0.4));
      h.mp = Math.min(d.maxMp, h.mp + Math.round(d.maxMp * 0.4));
    }
    const alive = here;
    let scene;
    if (alive.length >= 2) {
      const pairs = [];
      for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++) pairs.push([alive[i], alive[j]]);
      const fresh = pairs.filter(([a, b]) => !a.bonds[b.id]);
      const [a, b] = this.rng.pick(fresh.length ? fresh : pairs);
      const sc = this.rng.pick(CAMP_SCENES);
      const f = (t) => t.replaceAll('{a}', a.name).replaceAll('{b}', b.name);
      scene = { a: a.id, b: b.id, text: f(sc.text), opts: [f(sc.a), f(sc.b)], hints: ['Legame: amicizia (o amore)', 'Legame: rivalità'] };
    } else if (alive.length === 1) {
      const a = alive[0];
      const sc = this.rng.pick(SOLO_SCENES);
      scene = { a: a.id, solo: SOLO_SCENES.indexOf(sc), text: sc.text.replaceAll('{a}', a.name), opts: [sc.a, sc.b], hints: ['', ''] };
    }
    s.camp = { scene, result: null };
    s.phase = 'camp';
    this.log(`🔥 ${here.map((h) => h.name).join(', ')} si accampano (+40% PV e PM).`, 'good');
    if (scene) { s.vote = { kind: 'camp', n: 2, votes: {} }; this.tryResolveVote(); }
    else s.camp.result = { text: 'Una notte tranquilla.' };
  }
  resolveCamp(idx) {
    const s = this.s, sc = s.camp.scene;
    const a = this.hero(sc.a), b = sc.b && this.hero(sc.b);
    let text;
    if (sc.solo != null) {
      const def = SOLO_SCENES[sc.solo];
      const r = this.applyFx(idx === 0 ? def.fa : def.fb, a);
      text = r.gains.join(', ');
    } else if (a.bonds[b.id]) {
      this.grantXp(15);
      text = `Il legame tra ${a.name} e ${b.name} (${BONDS[a.bonds[b.id]].name}) si rafforza. +15 XP al gruppo.`;
    } else {
      let type = idx === 0 ? 'amici' : 'rivali';
      if (idx === 0 && (a.traits.includes('romantico') || b.traits.includes('romantico')) && this.rng.chance(0.6)) type = 'amanti';
      a.bonds[b.id] = type; b.bonds[a.id] = type;
      text = `${a.name} e ${b.name} ora sono ${BONDS[type].name.toLowerCase()}! ${BONDS[type].desc}`;
      this.chron(`${a.name} e ${b.name} divennero ${BONDS[type].name.toLowerCase()}.`);
      this.log(`${BONDS[type].icon} ${text}`, 'good');
    }
    s.camp.result = { text, choice: idx };
  }

  // ---------------- combattimento: uscita ----------------
  combatContinue() {
    const s = this.s, c = s.combat;
    if (s.phase !== 'combat' || !c || c.phase === 'fight') throw 'La battaglia non è finita';
    this.clearTimers();
    if (c.phase === 'fled' || c.phase === 'defeat') syncHeroes(this);
    if (c.phase === 'defeat') {
      s.combat = null;
      if (!this.aliveHeroes().length) return this.defeat();
      this.log('Gli eroi in battaglia sono caduti, ma i compagni lontani possono ancora soccorrerli (Cappella, Brace Vitale, Risveglio).', 'bad');
      s.phase = 'map';
      if (!s.endless && !this.activeHero()?.alive) this.advanceTurn();
      return;
    }
    s.combat = null;
    s.phase = 'map';
    if (!s.endless && !this.activeHero()?.alive) this.advanceTurn();
    for (const h of s.heroes) this.clampHero(h);
    if (c.phase === 'victory' && c.onWin) {
      const r = this.applyFx(c.onWin, null);
      if (r.endact) return this.endAct();
    }
  }
  defeat() {
    const s = this.s;
    if (s.endless) return abyssDefeat(this);
    if (s.fate >= 2) {
      s.fate -= 2;
      s.gold = Math.floor(s.gold / 2);
      s.threat = Math.min(100, s.threat + 10);
      for (const h of s.heroes) { const d = heroDerived(h, s); h.alive = true; h.hp = Math.round(d.maxHp * 0.3); h.pos = { ...s.map.start }; }
      s.party = { ...s.map.start };
      s.travel = this.newDayTravel(s.travel);
      s.phase = 'map';
      this.log('✨ L\'Ultima Scintilla: il Fato vi strappa alla morte. Vi risvegliate al villaggio, feriti e impoveriti (−2 Scintille, −50% oro, +10% Cenere).', 'fate');
      this.chron('Caddero, ma il Fato li riportò indietro.');
    } else this.gameOver('Il gruppo è caduto e nessuna Scintilla del Fato può salvarlo.');
  }
  gameOver(reason) {
    const s = this.s;
    this.clearTimers();
    s.phase = 'gameover';
    s.gameover = { reason };
    this.log('☠ ' + reason, 'bad');
  }

  // ---------------- atti, intermezzi, finali ----------------
  endAct() {
    const s = this.s;
    s.crystals++;
    if (s.tutorial) {
      s.phase = 'ending';
      s.ending = { ...TUTORIAL_ENDING, tutorial: true, heroes: s.heroes.map((h) => ({ name: h.name, cls: h.cls, alive: h.alive, age: h.age, level: h.level })) };
      this.log(`🌅 ${TUTORIAL_ENDING.title}`, 'title');
      return;
    }
    if (s.act >= 3) {
      s.phase = 'ending';
      s.ending = computeEnding(s);
      s.ending.chronicle = s.chronicle;
      s.ending.heroes = s.heroes.map((h) => ({ name: h.name, cls: h.cls, alive: h.alive, age: h.age, level: h.level }));
      this.log(`🌅 FINE: ${s.ending.title}`, 'title');
      addLegends(s.heroes.filter((h) => h.alive).map((h) => ({ id: h.id, name: h.name, cls: h.cls, traits: h.traits, transforms: h.transforms, look: h.look, age: h.age, title: s.ending.title })));
      this.autosave();
      return;
    }
    const ch = CHAPTERS[s.act];
    const gains = [];
    for (const h of s.heroes) {
      h.age += ch.years;
      const st = this.rng.pick(['str', 'vit', 'int', 'spi', 'dex', 'agi', 'luk']);
      h.bonusStats[st] = (h.bonusStats[st] || 0) + 1;
      if (h.level < MAX_LEVEL) { h.xp = 0; this.levelUp(h); }
      gains.push(`${h.name} (${h.age} anni): +1 ${STAT_NAMES[st]}, livello ${h.level}`);
    }
    s.phase = 'chapter';
    s.chapter = { act: s.act, title: ch.title, text: ch.text, years: ch.years, chronicle: (s.chronicle || []).filter((c) => c.act === s.act).map((c) => c.text), gains };
    this.autosave();
  }
  chapterContinue() {
    const s = this.s;
    if (s.phase !== 'chapter') throw 'Non ora';
    if (s.act === 1) {
      const top = Math.max(...Object.values(s.moral));
      s.mythicOpts = Object.keys(MYTHIC).map((id) => ({ id, score: s.moral[id] || 0, ok: (s.moral[id] || 0) >= 3 || (s.moral[id] || 0) === top }));
      s.phase = 'mythic';
      s.vote = { kind: 'mythic', n: 3, votes: {} };
      this.log('Le vostre scelte hanno aperto dei Sentieri Mitici. Votate quale percorrere.', 'title');
      return;
    }
    this.nextAct();
  }
  chooseMythic(idx) {
    const s = this.s;
    const id = s.mythicOpts[idx].id;
    s.mythic = id;
    s.fateMax += MYTHIC[id].fateMax || 0;
    s.fate = s.fateMax;
    this.chron(`Scelsero il ${MYTHIC[id].name}.`);
    this.log(`${MYTHIC[id].icon} Il gruppo intraprende il ${MYTHIC[id].name}!`, 'title');
    this.nextAct();
  }
  nextAct() {
    const s = this.s;
    s.chapter = null;
    s.threat = Math.max(10, Math.round(s.threat * 0.5));
    s.fate = Math.min(s.fateMax, s.fate + 2);
    this.log(ACTS[s.act + 1].name, 'title');
    this.setupAct(s.act + 1);
  }

  // ---------------- salvataggi ----------------
  meta() {
    const s = this.s;
    return { act: s.act, day: s.day, abyss: s.endless?.floor || 0, heroes: s.heroes.map((h) => `${h.name} (${CLASSES[h.cls].name} ${h.level})`).join(', '), phase: s.phase };
  }
  serialize() { return { ...this.s, combat: null, rng: this.rng.s, phase: this.s.phase === 'combat' ? 'map' : this.s.phase }; }
  save(name) {
    const st = this.serialize();
    if (this.s.phase === 'combat') { st.afterCombat = null; }
    const file = writeSave(name, st, this.meta());
    this.s.campaignName = name;
    this.log(`💾 Partita salvata: ${file}`, 'sys');
    return file;
  }
  autosave() { if (this.s.tutorial || this.s.endless) return; try { writeSave('autosalvataggio', this.serialize(), this.meta()); } catch (e) { console.error('autosave', e); } }
  load(file) {
    const data = readSave(file);
    this.clearTimers();
    const st = data.state;
    this.rng = new RNG(st.rng || 1);
    delete st.rng;
    st.log = st.log || [];
    this.s = st;
    const host = this.host();
    for (const h of st.heroes) {
      const p = Object.values(this.players).find((x) => x.name === h.ownerName && x.connected);
      h.owner = p ? p.id : host.id;
    }
    for (const h of st.heroes) h.pos ||= { ...(st.party || st.map?.start || { q: 0, r: 0 }) };
    if (st.master) {
      // il Master torna al suo posto se è connesso con lo stesso nome
      const mp = Object.values(this.players).find((x) => x.name === st.master.name && x.connected);
      st.master.pid = mp ? mp.id : null;
    }
    if (st.map && !st.endless && !st.travel?.order) { st.travel = this.newDayTravel(st.travel); this.syncFocus(); }
    if (st.master && (st.travel?.stage === 'master' || st.travel?.stage === 'dawn')) this.armMasterTimer();
    if (st.endless && st.phase === 'map') nextFloor(this);
    else if (st.endless && st.phase === 'abyss' && st.endless.entering != null) enterRoom(this);
    if (this.s.vote) this.tryResolveVote();
    this.log(`📂 Caricata la partita «${data.meta?.name || file}».`, 'sys');
  }
  listSaves() { return listSaves(); }
  legends() { return readLegends(); }

  // ---------------- vista per i client ----------------
  view(pid) {
    const s = this.s;
    const v = { ...s };
    if (s.master) v.master = masterView(this, pid);
    if (s.combat && s.combat.phase === 'fight') {
      const u = s.combat.units.find((x) => x.id === s.combat.active);
      v.combat = { ...s.combat, avail: u && u.side === 'hero' ? availableActions(this, u) : null };
    }
    return v;
  }
}
