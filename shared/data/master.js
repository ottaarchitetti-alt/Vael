// Modalità Master: un giocatore non guida eroi ma racconta la storia giocando carte.
// Le regole di pesca e di costo sono descritte nella scheda tecnica (docs/scheda-tecnica.html, «Il Master»).
export const MASTER = {
  handMax: 5, // carte in mano al massimo
  drawStart: 5, // carte all'inizio della campagna (e di ogni atto)
  trameStart: 3, // Trame (la risorsa per giocare le carte) all'inizio
  trameDay: 3, // Trame guadagnate a ogni alba
  trameMax: 6, // Trame accumulabili al massimo
  combatPerDay: 1, // combattimenti proposti al massimo per giornata
  reactMs: 25000, // turno di reazione dopo ogni eroe: poi il Master passa da solo
  dawnMs: 40000, // turno dell'alba
  armedMax: 2, // trappole preparate sulla mappa al massimo
  checkCost: 1, // Trame per una prova improvvisata
  inspirePerDay: 2, // Ispirazioni che il Master può dare in una giornata
  rewardCost: 2, // Trame per una ricompensa su misura (una al giorno)
  legendary: 3, // azioni leggendarie di un boss per round
  legendMs: 8000, // finestra per un'azione leggendaria dopo il turno di un eroe
  clocksMax: 4, // orologi di progresso al massimo
};

// ---------------- Il lato del Master: gioca con il gruppo o contro di esso ----------------
// Ogni lato ha strumenti diversi e un contrappeso, così nessuno dei due rende la partita
// troppo facile o troppo dura rispetto alla campagna classica.
export const STANCES = {
  contro: {
    name: 'Avversario', icon: '😈', color: '#e0707a',
    short: 'Il Master gioca contro il gruppo',
    rules: [
      'Comanda i nemici in battaglia e dà ai boss le azioni leggendarie.',
      'Il suo mazzo non ha doni né scene di riposo; non fa ricompense.',
      'Regola della pietà: con PV medi sotto il 35% non può scatenare battaglie né ferire il gruppo.',
      'Taglia: le battaglie che scatena danno +25% di XP e oro.',
      'Incontri «Mortale» una sola volta per atto.',
    ],
    mercyHp: 0.35, bounty: 0.25, commands: true, gifts: false, mortalPerAct: 1, nightAmbush: false,
  },
  con: {
    name: 'Alleato', icon: '🤝', color: '#8fb878',
    short: 'Il Master gioca con il gruppo',
    rules: [
      'I nemici combattono da soli; i boss non hanno azioni leggendarie.',
      'Il mazzo pende verso i doni, ma al massimo 2 doni al giorno (Imprevisti benevoli, riposi, ricompense).',
      'Ogni dono ha un prezzo: la Cenere Marea avanza del 2% per ogni Trama spesa.',
      'Gli agguati notturni tornano come nella campagna classica.',
      'Niente incontri «Mortale»; nessuna taglia sulle battaglie.',
    ],
    mercyHp: 0, bounty: 0, commands: false, gifts: true, giftsPerDay: 2, giftThreat: 2, mortalPerAct: 0, nightAmbush: true,
  },
};
export const DEFAULT_STANCE = 'contro';
export const stanceOf = (s) => STANCES[s?.masterStance] || STANCES[DEFAULT_STANCE];
// carta «dono»: aiuta il gruppo (conta nel limite giornaliero dell'Alleato)
export const isGift = (card) => !!(card && ((card.type === 'imprevisto' && card.good) || (card.type === 'evento' && card.rest)));
// carta che ferisce il gruppo (bloccata dalla Regola della pietà)
export const isHarm = (card) => !!(card && (card.type === 'combattimento' || (card.type === 'imprevisto' && !card.good && MISHAPS[card.key]?.fx?.some(([t, v]) => t === 'hp' && v < 0))));

// I quattro mazzi. w = peso base nella scelta del mazzo da cui pescare.
export const CARD_TYPES = {
  evento: { name: 'Evento', icon: '📜', color: '#e0c890', w: 3, desc: 'Una scena narrativa con scelte e prove: il gruppo vota.' },
  combattimento: { name: 'Combattimento', icon: '⚔', color: '#e0707a', w: 3, desc: 'Una battaglia contro l\'eroe scelto e i compagni entro 3 caselle. Scegli tu lo sfondo.' },
  terreno: { name: 'Terreno', icon: '⛰', color: '#8fb878', w: 2, desc: 'Cambia il bioma di una casella (o di un\'area) della mappa; in battaglia cambia lo sfondo.' },
  trappola: { name: 'Trappola', icon: '🕸', color: '#b098c8', w: 0, desc: 'Una carta preparata su una casella: scatta quando un eroe ci passa.' },
  imprevisto: { name: 'Imprevisto', icon: '✶', color: '#9fb6e8', w: 2, desc: 'Un colpo di scena immediato: un dono, una sventura, una deviazione.' },
};

// Eventi che riposano il gruppo: più probabili quando i PV sono bassi
export const REST_EVENTS = ['fuoco_viandanti', 'bivacco_ordine', 'santuario_infranto'];

// Carte combattimento: spec come in startCombat ('random' usa la tabella dell'atto e del bioma)
export const COMBAT_CARDS = {
  agguato: { name: 'Agguato', cost: 2, spec: 'random', desc: 'Nemici del luogo sbucano dalla bruma.' },
  pattuglia: { name: 'Pattuglia', cost: 2, spec: 'fixed', desc: 'Un gruppo preciso di nemici: sai già chi sono.' },
  elite: { name: 'Campione Oscuro', cost: 3, spec: 'elite', desc: 'Un nemico d\'élite con la sua scorta. Più rischio, più bottino.' },
};

// Carte terreno: radius 0 = una casella, 1 = la casella e le 6 vicine
export const TERRAIN_CARDS = {
  muta: { name: 'Il Terreno Muta', cost: 1, radius: 0, desc: 'Una casella cambia bioma.' },
  frana: { name: 'Frana di Cenere', cost: 2, radius: 1, desc: 'Una casella e le sei attorno cambiano bioma.' },
};
// biomi che il Master può evocare: mai montagne o acqua, per non chiudere i sentieri
export const MASTER_BIOMES = ['prato', 'bosco', 'colline', 'palude', 'bosco_morto', 'cenere', 'rovine'];

// Imprevisti. good = benevolo (aiuta il gruppo), fx come negli eventi; special = effetto gestito dal server
export const MISHAPS = {
  fonte: { name: 'Fonte Nascosta', cost: 1, good: true, rest: true, text: 'Tra le rocce sgorga acqua limpida, l\'ultima di Vael.', fx: [['hp', 25, 'all'], ['mp', 15, 'all']] },
  sonno: { name: 'Notte Senza Sogni', cost: 2, good: true, rest: true, text: 'Per una volta il buio è gentile: il gruppo dorme davvero.', fx: [['hp', 40, 'all'], ['mp', 30, 'all']] },
  selvaggina: { name: 'Selvaggina', cost: 1, good: true, food: true, text: 'Una lepre di bruma finisce nel laccio.', fx: [['rations', 3]] },
  vento: { name: 'Vento in Poppa', cost: 1, good: true, special: 'steps', v: 2, text: 'Il vento spinge alle spalle: l\'eroe scelto avrà 2 passi in più al suo prossimo turno.' },
  cartografo: { name: 'Mappa Sgualcita', cost: 1, good: true, text: 'Un vecchio foglio indica le strade attorno.', fx: [['reveal', 4]] },
  scintilla: { name: 'Scintilla nel Buio', cost: 2, good: true, text: 'Una favilla dorata si posa sul gruppo.', fx: [['fate', 1]] },
  nebbia: { name: 'Nebbia Fitta', cost: 1, good: false, special: 'steps', v: -2, text: 'La bruma si chiude: l\'eroe scelto avrà 2 passi in meno al suo prossimo turno.' },
  gelo: { name: 'Notte Gelida', cost: 1, good: false, text: 'Il freddo morde le ossa.', fx: [['hp', -10, 'all']] },
  marea: { name: 'Marea di Cenere', cost: 1, good: false, text: 'La Cenere Marea avanza di colpo.', fx: [['threat', 4]] },
  ladri: { name: 'Mani Leste', cost: 1, good: false, text: 'Qualcuno ha frugato negli zaini durante la notte.', fx: [['gold', -15], ['rations', -1]] },
};

// ---------------- Prove improvvisate: esiti che il Master sceglie per successo e fallimento ----------------
export const CHECK_OUTCOMES = {
  nulla: { name: 'Nulla di fatto', fx: [] },
  danno: { name: 'Ferita (−15% PV)', fx: [['hp', -15, 'roller']] },
  cura: { name: 'Sollievo (+20% PV)', fx: [['hp', 20, 'roller']] },
  oro: { name: 'Monete (+20 oro)', fx: [['gold', 20]] },
  oggetto: { name: 'Un oggetto', fx: [['item', 'random']] },
  rivela: { name: 'Scoperta (rivela i dintorni)', fx: [['reveal', 3]] },
  xp: { name: 'Esperienza (+15 XP)', fx: [['xp', 15]] },
  ispirazione: { name: 'Ispirazione', fx: [['inspire']] },
  minaccia: { name: 'La Cenere avanza (+3%)', fx: [['threat', 3]] },
  razioni: { name: 'Razioni perdute (−2)', fx: [['rations', -2]] },
  agguato: { name: 'Un agguato!', fx: [['combat', 'random']] },
};

// ---------------- Costruttore di incontri (Guida del Dungeon Master, «budget» di difficoltà) ----------------
// budget = somma per eroe di BASE[atto] × (1 + 0,15 × (livello − 1)); valore = XP dei nemici × moltiplicatore per il numero
export const ENCOUNTER_BASE = { 1: 30, 2: 60, 3: 100 };
export const DIFFICULTIES = [
  { id: 'facile', name: 'Facile', max: 0.8, cost: 1, color: '#8fb878' },
  { id: 'media', name: 'Media', max: 1.2, cost: 2, color: '#e0c890' },
  { id: 'difficile', name: 'Difficile', max: 1.7, cost: 3, color: '#e0907a' },
  { id: 'mortale', name: 'Mortale', max: 2.4, cost: 4, color: '#e0506a' },
];
export const ENCOUNTER_MAX = 5;
export function encounterRating(levels, act, xps) {
  const unit = ENCOUNTER_BASE[act] || ENCOUNTER_BASE[1];
  const budget = Math.max(1, levels.reduce((a, L) => a + unit * (1 + 0.15 * (L - 1)), 0));
  const n = xps.length;
  const mul = n <= 1 ? 1 : n === 2 ? 1.5 : 2;
  const value = Math.round(xps.reduce((a, b) => a + b, 0) * mul);
  const ratio = value / budget;
  const diff = DIFFICULTIES.find((d) => ratio <= d.max) || null;
  return { value, budget: Math.round(budget), ratio, diff, cost: diff?.cost ?? null, allowed: !!diff && n > 0 && n <= ENCOUNTER_MAX };
}

// ---------------- Azioni leggendarie dei boss ----------------
export const LEGENDARY = {
  colpo: { name: 'Colpo Leggendario', cost: 1, desc: 'Un attacco su un eroe' },
  ruggito: { name: 'Ruggito Leggendario', cost: 2, desc: 'Può terrorizzare tutti gli eroi' },
  rigenera: { name: 'Rigenerazione', cost: 2, desc: 'Il boss recupera PV' },
};

// ---------------- PNG al volo ----------------
export const NPC_NAMES = ['Orsola', 'Gaspare', 'Ilda', 'Fiore il Guercio', 'Madre Teodora', 'Nerio', 'Bastiano', 'Zelda la Cenerina', 'Fra\' Cupo', 'Tilde', 'Ugo delle Lanterne', 'Ser Mansueto', 'Agnese', 'Vito Mezzaluna', 'Rosmunda', 'il Barcaiolo'];
export const NPC_TRAITS = ['sospettoso', 'logorroico', 'ferito e stanco', 'avido', 'devoto all\'Eclisse', 'terrorizzato dal buio', 'gentile ma bugiardo', 'ubriaco', 'nobile decaduto', 'spia della Fratellanza', 'vecchio e saggio', 'bambino troppo serio'];
export const NPC_VOICES = ['parla sottovoce', 'ride a sproposito', 'balbetta', 'usa parole antiche', 'tossisce cenere', 'canticchia', 'non guarda mai negli occhi', 'urla tutto'];
