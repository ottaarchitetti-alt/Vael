// Spiegazioni delle statistiche: a cosa servono e cosa aumentano, ricavate dalle formule vere (shared/rules.js)
import { CLASSES } from '/shared/data/classes.js';
import { STAT_NAMES, heroDerived, checkBonus, mod } from '/shared/rules.js';
import { esc } from './util.js';

const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);

// a cosa serve, in breve (per le carte dei talenti) e per esteso (per il riquadro al passaggio del mouse)
export const STAT_INFO = {
  str: { short: 'attacco con spade, asce, mazze e lance', role: 'La potenza fisica.', gives: ['<b>Attacco</b> +1,5 per punto, con tutte le armi tranne pugnali e archi'] },
  vit: { short: 'più PV e più Difesa', role: 'La resistenza del corpo.', gives: ['<b>PV massimi</b> +2 per punto', '<b>Difesa</b> +0,6 per punto (meno danni fisici subiti)'] },
  int: { short: 'magia d\'attacco e PM', role: 'La mente e lo studio delle arti arcane.', gives: ['<b>Magia</b> +1,5 per punto, se è più alto dello Spirito', '<b>PM massimi</b> +1 ogni 2 punti'] },
  spi: { short: 'cure, difesa magica e PM', role: 'La fede e la forza d\'animo.', gives: ['<b>Cura</b> +1,6 per punto', '<b>Difesa magica</b> +0,6 per punto', '<b>PM massimi</b> +1 per punto', '<b>Magia</b> +1,5 per punto, se è più alto dell\'Intelletto'] },
  dex: { short: 'attacco con pugnali e archi', role: 'La precisione e la mano lesta.', gives: ['<b>Attacco</b> +1,5 per punto, con pugnali e archi'] },
  agi: { short: 'velocità, turni e schivata', role: 'La prontezza dei movimenti.', gives: ['<b>Velocità</b> +1 per punto: chi è più veloce agisce prima in battaglia e nel viaggio, e fuggire riesce più spesso', '<b>Schivata</b> +1% ogni 4 punti'] },
  luk: { short: 'colpi critici', role: 'Il favore della sorte.', gives: ['<b>Critico</b> +1% ogni 3 punti (si parte dal 5%)'] },
};

// statistiche derivate (riga sotto la griglia nella scheda, e bonus dei talenti)
export const DERIVED_INFO = {
  atk: ['Attacco', 'Danno degli attacchi fisici. Viene da Forza, o da Destrezza con pugnali e archi, più l\'arma.'],
  mag: ['Magia', 'Danno degli incantesimi. Viene dal più alto tra Intelletto e Spirito.'],
  heal: ['Cura', 'Quanto curano le abilità di guarigione. Viene dallo Spirito.'],
  def: ['Difesa', 'Riduce i danni fisici subiti. Viene dal Vigore e dall\'armatura.'],
  mdef: ['Difesa magica', 'Riduce i danni magici subiti. Viene dallo Spirito.'],
  spd: ['Velocità', 'Ordine dei turni in battaglia e nel viaggio, e probabilità di fuga. Viene dalla Rapidità.'],
  crit: ['Critico', 'Probabilità di un colpo critico, che fa molti più danni. Viene dalla Fortuna.'],
  eva: ['Schivata', 'Probabilità di evitare del tutto un attacco. Viene dalla Rapidità.'],
  hp: ['PV', 'Punti vita: a zero l\'eroe cade.'],
  mp: ['PM', 'Punti mana: si spendono per le abilità.'],
  hpPct: ['PV %', 'Aumenta in percentuale i PV massimi.'],
  defPct: ['Difesa %', 'Aumenta in percentuale la Difesa.'],
  dmgPct: ['Danni %', 'Aumenta in percentuale tutti i danni inflitti.'],
  healPct: ['Cure %', 'Aumenta in percentuale le cure date.'],
};

// riquadro completo per una statistica dell'eroe: valore, effetti, peso nelle prove
export function statTip(h, k, s) {
  const d = heroDerived(h, s), cls = CLASSES[h.cls], v = d.stats[k], info = STAT_INFO[k];
  const notes = [];
  if ((k === 'str' || k === 'dex') && d.wtype) {
    const usesDex = ['pugnale', 'arco'].includes(d.wtype);
    const mine = (k === 'dex') === usesDex;
    notes.push(mine ? `Con l'arma attuale conta per l'Attacco (${d.atk}).` : `Con l'arma attuale non conta per l'Attacco: lo dà ${usesDex ? 'la Destrezza' : 'la Forza'}.`);
  }
  if (k === 'int' || k === 'spi') {
    const other = k === 'int' ? 'spi' : 'int';
    notes.push(v >= d.stats[other] ? `Ora è questa a dare la Magia (${d.mag}).` : `Ora la Magia (${d.mag}) viene da ${STAT_NAMES[other]}, che è più alto.`);
  }
  const cb = checkBonus(h, k, s);
  return `<div class="tip-h"><b>${STAT_NAMES[k]}</b><span>${v}</span></div>
    <div class="tip-role">${info.role}</div>
    <ul class="tip-list">${info.gives.map((g) => `<li>${g}</li>`).join('')}</ul>
    ${notes.length ? `<div class="tip-note">${notes.join(' ')}</div>` : ''}
    <div class="tip-foot">Prove di ${STAT_NAMES[k]} negli eventi: <b>${sign(cb)}</b> al d20
      <small>(modificatore ${sign(mod(v))}, cresce ogni 2 punti${cls.prof.includes(k) ? ' · +2 perché è un punto forte della classe' : ''})</small></div>`;
}

export function derivedTip(key, value) {
  const [name, text] = DERIVED_INFO[key] || [key, ''];
  return `<div class="tip-h"><b>${esc(name)}</b>${value != null ? `<span>${esc(value)}</span>` : ''}</div><div class="tip-role">${esc(text)}</div>`;
}

// spiegazione breve dei bonus di un talento o di una sottoclasse: «Forza: attacco con spade…»
export function bonusExplain(bonus) {
  return Object.keys(bonus || {}).map((k) => STAT_INFO[k] ? `<span><b>${STAT_NAMES[k]}</b>: ${STAT_INFO[k].short}</span>` : DERIVED_INFO[k] ? `<span><b>${DERIVED_INFO[k][0]}</b>: ${DERIVED_INFO[k][1].split('.')[0].toLowerCase()}</span>` : '').filter(Boolean).join('');
}
// riquadro con tutte le voci di un bonus
export function bonusTip(bonus) {
  return Object.keys(bonus || {}).map((k) => STAT_INFO[k]
    ? `<div class="tip-h"><b>${STAT_NAMES[k]}</b></div><ul class="tip-list">${STAT_INFO[k].gives.map((g) => `<li>${g}</li>`).join('')}</ul>`
    : DERIVED_INFO[k] ? derivedTip(k) : '').join('');
}
