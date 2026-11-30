// Interfaccia del Master: mano di carte, bersagli, vista della mappa; avviso ai giocatori quando gioca una carta
import { CARD_TYPES, MASTER, stanceOf, isGift, isHarm } from '/shared/data/master.js';
import { BIOMES } from '/shared/data/mythic.js';
import { hkey } from '/shared/rules.js';
import { esc } from './util.js';
import { renderTableTab, renderNpcAndRecap, renderClocksTab, renderClocksPublic, renderScreenTab, renderEncounterBuilder, encounterInfo } from './mastertools.js';

export const iAmMaster = (app) => !!app.state?.master && app.state.master.pid === app.me?.playerId;

const pips = (n, max) => Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');

// è il turno del Master sulla mappa? (dopo un eroe: 'master', all'alba: 'dawn')
export const masterTurn = (s) => (s.phase === 'map' && (s.travel?.stage === 'master' || s.travel?.stage === 'dawn') ? s.travel.stage : null);
// perché una carta non si può giocare adesso (null = si può); arm = prepararla come trappola
function blocked(app, c, arm = false) {
  const s = app.state, m = s.master;
  if (m.trame < c.cost) return `Servono ${c.cost} Trame`;
  const st = stanceOf(s);
  if (isGift(c) && !st.gifts) return 'Un Master avversario non fa doni';
  if (isGift(c) && (m.giftsToday || 0) >= st.giftsPerDay) return `Già ${st.giftsPerDay} doni oggi`;
  if (isHarm(c) && !arm && mercyOn(s)) return 'Regola della pietà: il gruppo è allo stremo';
  const fight = s.phase === 'combat' && s.combat?.phase === 'fight';
  if (c.type === 'terreno' && fight && !arm) return null;
  if (s.phase !== 'map') return c.type === 'terreno' ? 'Si gioca sulla mappa o in battaglia' : 'Si gioca durante il viaggio';
  const turn = masterTurn(s);
  if (!turn) return 'Aspetta il tuo turno';
  if (turn === 'master' && s.travel.masterUsed) return 'Hai già giocato in questo turno';
  if (arm) return (m.armed?.length || 0) >= MASTER.armedMax ? `Al massimo ${MASTER.armedMax} trappole` : null;
  if (turn === 'dawn' && c.type !== 'terreno' && c.type !== 'imprevisto') return 'All\'alba puoi solo prepararla come trappola';
  if (c.type === 'combattimento' && m.combatsToday >= MASTER.combatPerDay) return 'Già una battaglia oggi';
  return null;
}
// Regola della pietà (Avversario): PV medi del gruppo sotto la soglia
export const mercyOn = (s) => { const st = stanceOf(s); return st.mercyHp > 0 && s.master?.ctx && s.master.ctx.hp < st.mercyHp; };
const canArm = (c) => c.type === 'evento' || c.type === 'combattimento';

function cardHtml(app, c) {
  const T = CARD_TYPES[c.type];
  const sel = app.ui.mSel === c.uid;
  const why = blocked(app, c) && (!canArm(c) || blocked(app, c, true));
  return `<div class="mcard ${sel ? 'sel' : ''} ${why ? 'off' : ''}" style="--tc:${T.color}" data-act="mcard" data-uid="${c.uid}" title="${esc(T.desc)}">
    <div class="mc-head"><span class="mc-ic">${T.icon}</span><b>${esc(c.name)}</b><span class="mc-cost" title="Costo in Trame">${'◆'.repeat(c.cost)}</span></div>
    <div class="mc-type">${T.name}${c.rest ? ' · riposo' : ''}${c.type === 'imprevisto' ? (c.good ? ' · benevolo' : ' · avverso') : ''}</div>
    <div class="mc-desc">${esc(c.desc)}</div>
    ${why ? `<div class="mc-why">${esc(blocked(app, c))}</div>` : ''}
  </div>`;
}

function targetBox(app, c) {
  const s = app.state;
  const why = blocked(app, c);
  const fight = s.phase === 'combat';
  const alive = s.heroes.filter((h) => h.alive);
  // di norma la carta va sull'eroe che ha appena camminato
  const act = s.travel?.masterFor || s.travel?.order?.[s.travel.cur];
  const tgt = app.ui.mHero && alive.some((h) => h.id === app.ui.mHero) ? app.ui.mHero : (alive.find((h) => h.id === act) || alive[0])?.id;
  const heroPick = `<div class="mt-row"><span>Su chi</span><div>${alive.map((h) => `<button class="chip ${h.id === tgt ? 'sel' : ''}" data-act="mhero" data-hero="${h.id}">${esc(h.name)}</button>`).join('')}</div></div>`;
  let body = '';
  if (c.type === 'evento' || ['vento', 'nebbia'].includes(c.key)) body = heroPick;
  if (['vento', 'nebbia'].includes(c.key)) body += '<p class="mt-hint">Vale al prossimo turno dell\'eroe scelto.</p>';
  if (c.type === 'combattimento') {
    const h = s.heroes.find((x) => x.id === tgt);
    const here = h?.pos && s.map?.tiles[hkey(h.pos.q, h.pos.r)]?.b;
    const bg = app.ui.mBg || '';
    body = heroPick + `<div class="mt-row"><span>Nemici</span><div><button class="chip ${app.ui.mBuild ? 'sel' : ''}" data-act="mbuild">⚙ Componi tu i nemici</button></div></div>${app.ui.mBuild ? renderEncounterBuilder(app) : ''}<div class="mt-row"><span>Sfondo</span><select data-uikey="mBg">
      <option value="" ${bg ? '' : 'selected'}>Il luogo dell'eroe${here ? ` (${esc(BIOMES[here].name)})` : ''}</option>
      ${Object.entries(BIOMES).filter(([, b]) => !b.water).map(([k, b]) => `<option value="${k}" ${bg === k ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
    </select></div>`;
  }
  if (c.type === 'terreno' && !fight) body = `<p class="mt-hint">⛰ Clicca una casella sulla mappa${c.radius ? ' (cambia anche le 6 attorno)' : ''}: diventerà <b>${esc(BIOMES[c.biome].name)}</b>.</p>`;
  if (c.type === 'terreno' && fight) body = `<p class="mt-hint">Il campo di battaglia diventerà <b>${esc(BIOMES[c.biome].name)}</b>.</p>`;
  const needsTile = c.type === 'terreno' && !fight;
  const arming = app.ui.mArm === c.uid;
  const armWhy = canArm(c) ? blocked(app, c, true) : 'no';
  if (arming) body = `<p class="mt-hint">🕸 Clicca la casella dove nascondere la trappola: scatterà sul primo eroe che ci entra. I giocatori non sapranno né cosa né dove.</p>
    <input id="mHint" maxlength="120" placeholder="Indizio per chi passa accanto (facoltativo): «l'erba è calpestata di fresco»" value="${esc(app.ui.mHint || '')}" data-uikey="mHint">
    <p class="mt-hint">Chi fa la Vedetta vicino alla trappola può scoprirla e disinnescarla.</p>`;
  return `<div class="mtarget">${body}
    ${(() => { const enc = c.type === 'combattimento' && app.ui.mBuild ? encounterInfo(app) : null; const encWhy = enc && (!enc.allowed ? 'Incontro oltre Mortale' : enc.stanceWhy || (s.master.trame < enc.cost ? `Servono ${enc.cost} Trame` : null));
      return `<div class="btnrow">${needsTile || arming ? '' : `<button class="primary" data-act="mplay" data-uid="${c.uid}" data-hero="${tgt || ''}" ${why || encWhy ? `disabled title="${esc(encWhy || why)}"` : ''}>Gioca la carta${enc?.allowed ? ` (${enc.cost} Trame)` : ''}</button>`}`; })()}
    ${canArm(c) && !arming ? `<button data-act="marm" data-uid="${c.uid}" ${armWhy ? `disabled title="${esc(armWhy)}"` : ''} title="Nascondi la carta su una casella">🕸 Trappola</button>` : ''}
    <button class="ghost" data-act="mdiscard" data-uid="${c.uid}" title="La carta lascia la mano; all'alba ne peschi un'altra">Scarta</button>
    <button class="ghost" data-act="mcard" data-uid="">Chiudi</button></div>
  </div>`;
}

// barra in basso durante il turno del Master
export function renderMasterTurnBar(app) {
  const s = app.state, t = s.travel, m = s.master;
  const mine = iAmMaster(app);
  const who = t.stage === 'master' ? s.heroes.find((h) => h.id === t.masterFor) : null;
  const p = app.players.find((x) => x.id === m?.pid);
  const title = t.stage === 'dawn' ? '🌅 L\'alba del Master' : `🎭 Il Master reagisce al cammino di <b>${esc(who?.name || '')}</b>`;
  const hint = mine
    ? (t.stage === 'dawn' ? 'Prepara la giornata: carte Terreno e Imprevisti, oppure nascondi una trappola. Quando hai finito, dai inizio al giorno.' : 'Puoi giocare una carta (su questo eroe o su un altro) o nascondere una trappola. Oppure passa.')
    : `${esc(p?.name || 'Il Master')} sta decidendo: ${t.stage === 'dawn' ? 'prepara la giornata' : 'forse succederà qualcosa'}...`;
  return `<div class="travel master-turn">
    <div class="tr-title">${title} <span class="mw-timer" data-key="t${t.masterKey}"></span></div>
    <p class="muted small">${hint}</p>
    ${mine || app.me?.isHost ? `<div class="btnrow"><button class="${mine ? 'primary' : 'ghost'}" data-act="mpass">${t.stage === 'dawn' ? '☀ Inizia la giornata' : 'Passo'}</button></div>` : ''}
  </div>`;
}

export function renderMasterPanel(app) {
  const s = app.state, m = s.master;
  if (!m || !['map', 'combat', 'event', 'town', 'camp'].includes(s.phase)) return '';
  if (!iAmMaster(app)) {
    const p = app.players.find((x) => x.id === m.pid);
    const st = stanceOf(s);
    return `<div class="mpanel mini-wrap"><div class="mini" title="${esc(st.short)}: ${esc(st.rules.join(' '))}">${st.icon} <b>${esc(p?.name || m.name || 'Master')}</b>${p && !p.connected ? ' <small>(disconnesso)</small>' : ''}<span><i class="m-side" style="--sc:${st.color}">${st.name}</i> ${m.handCount ?? 0} carte · ${m.trame ?? 0} Trame${m.armedCount ? ` · 🕸 ${m.armedCount}` : ''}</span></div>${renderClocksPublic(m.clocks)}</div>`;
  }
  if (!m.hand) return '';
  const sel = m.hand.find((c) => c.uid === app.ui.mSel);
  const odds = m.odds ? Object.entries(m.odds).map(([k, v]) => `<span title="${esc(CARD_TYPES[k].name)}">${CARD_TYPES[k].icon} ${v}%</span>`).join('') : '';
  const ctx = m.ctx;
  const st = stanceOf(s);
  return `<div class="mpanel ${app.ui.mMin ? 'min' : ''}">
    <div class="mp-head"><b title="${esc(st.rules.join(' '))}">${st.icon} Il Master</b>
      <span class="mp-trame" title="Trame: ne guadagni ${MASTER.trameDay} a ogni alba, al massimo ${MASTER.trameMax}">${pips(m.trame, MASTER.trameMax)}</span>
      <button class="ghost small" data-act="mmin" title="Riduci">${app.ui.mMin ? '▸' : '–'}</button></div>
    ${app.ui.mMin ? '' : `
    <div class="mp-sub"><i class="m-side" style="--sc:${st.color}" title="${esc(st.rules.join(' '))}">${st.icon} ${st.name}</i> Trame ${m.trame}/${MASTER.trameMax} · battaglie oggi ${m.combatsToday}/${MASTER.combatPerDay} · mano ${m.hand.length}/${MASTER.handMax}${st.gifts ? ` · doni oggi ${m.giftsToday || 0}/${st.giftsPerDay}` : ''}</div>
    ${mercyOn(s) ? `<div class="mp-mercy" title="Finché i PV medi restano sotto il ${Math.round(st.mercyHp * 100)}% non puoi scatenare battaglie né ferire il gruppo; le trappole di battaglia restano mute.">🕊 Regola della pietà: il gruppo è allo stremo (PV medi ${Math.round(ctx.hp * 100)}%)</div>` : ''}
    <div class="mp-view">
      <button class="chip ${app.ui.mAll !== false ? 'sel' : ''}" data-act="mall" title="Mostra anche le caselle che il gruppo non ha ancora scoperto">👁 Tutta la mappa</button>
      <button class="chip" data-act="moverview" title="Allontana la visuale e inquadra la mappa intera">🗺 Vista d'insieme</button>
      <button class="chip" data-act="mfollow" title="Torna a seguire l'eroe di turno">◎ Segui</button>
    </div>
    ${masterTurn(s) ? `<div class="mp-turn">${masterTurn(s) === 'dawn' ? '🌅 È l\'alba: tocca a te' : s.travel.masterUsed ? '✔ Hai giocato la tua carta' : '🎭 Tocca a te: una carta o passa'}</div>` : s.phase === 'map' ? '<div class="mp-turn wait">Gli eroi camminano: giocherai alla fine del turno di ciascuno.</div>' : ''}
    ${m.armed?.length ? `<div class="mp-traps">🕸 Trappole ${m.armed.length}/${MASTER.armedMax}: ${m.armed.map((x) => `<button class="chip" data-act="qfocus" data-q="${x.q}" data-r="${x.r}" title="Mostra sulla mappa">${esc(x.card.name)}</button>`).join('')}</div>` : ''}
    <div class="mp-tabs">${[['carte', '🃏 Carte'], ['tavolo', '🎲 Tavolo'], ['voce', '🗣 Voce'], ['orologi', '⏳ Orologi'], ['schermo', '📜 Schermo']].map(([k, n]) => `<button class="${(app.ui.mTab || 'carte') === k ? 'sel' : ''}" data-act="mtab" data-tab="${k}">${n}</button>`).join('')}</div>
    ${(app.ui.mTab || 'carte') === 'tavolo' ? renderTableTab(app) : ''}
    ${app.ui.mTab === 'voce' ? renderVoice(app) + renderNpcAndRecap(app) : ''}
    ${app.ui.mTab === 'orologi' ? renderClocksTab(app) : ''}
    ${app.ui.mTab === 'schermo' ? renderScreenTab(app) : ''}
    ${(app.ui.mTab || 'carte') === 'carte' ? `
    ${s.phase === 'combat' && s.combat?.phase === 'fight' && !st.commands ? '<div class="mp-fight">⚔ Da Alleato i nemici combattono da soli.</div>' : ''}
    ${s.phase === 'combat' && s.combat?.phase === 'fight' && st.commands ? `<div class="mp-fight">⚔ Nemici: <b>${s.combat.masterAuto ? 'automatici' : 'li comandi tu'}</b>
      <button class="chip ${s.combat.masterAuto ? '' : 'sel'}" data-act="eautotoggle">${s.combat.masterAuto ? '🎭 Riprendi il comando' : '⚙ Automatici'}</button></div>` : ''}
    ${odds ? `<div class="mp-odds" title="Probabilità del prossimo mazzo da cui pescherai${ctx ? ` — bioma: ${BIOMES[ctx.biome]?.name}, PV medi ${Math.round(ctx.hp * 100)}%, Cenere ${ctx.threat}%` : ''}"><small>Prossima pesca</small>${odds}</div>` : ''}
    <div class="mp-hand">${m.hand.length ? m.hand.map((c) => cardHtml(app, c) + (c === sel ? targetBox(app, c) : '')).join('') : '<p class="muted small">Mano vuota: all\'alba peschi di nuovo.</p>'}</div>
    ${sel ? '' : '<p class="muted small mp-tip">Scegli una carta per giocarla.</p>'}` : ''}`}
  </div>`;
}

// avviso a tutto il tavolo quando il Master gioca una carta
export function showMasterCue(app) {
  const lp = app.state?.master?.lastPlay;
  if (app.ui.cueSeq == null) { app.ui.cueSeq = lp?.seq || 0; return; } // al primo stato non si ripete l'ultima carta
  if (!lp || lp.seq <= app.ui.cueSeq) return;
  app.ui.cueSeq = lp.seq;
  let box = document.getElementById('mastercue');
  if (!box) { box = document.createElement('div'); box.id = 'mastercue'; document.getElementById('ui').appendChild(box); }
  const T = CARD_TYPES[lp.type];
  box.style.setProperty('--tc', T.color);
  box.innerHTML = `<div class="cue-k">🎭 ${iAmMaster(app) ? 'Hai giocato' : 'Il Master gioca'} una carta ${esc(T.name)}</div>
    <div class="cue-n">${lp.icon} ${esc(lp.name)}</div><div class="cue-t">${esc(lp.text)}</div>`;
  box.classList.remove('show'); void box.offsetWidth; box.classList.add('show');
  clearTimeout(app.ui.cueT);
  app.ui.cueT = setTimeout(() => box.classList.remove('show'), 5200);
}

// il Master vede tutta la mappa: le caselle non scoperte gli appaiono rivelate
export function masterMapView(app, s) {
  if (!iAmMaster(app) || app.ui.mAll === false || !s.map) return s;
  const tiles = {};
  for (const [k, t] of Object.entries(s.map.tiles)) tiles[k] = t.rev ? t : { ...t, rev: true };
  return { ...s, map: { ...s.map, tiles } };
}

// ---------------- La voce del Master ----------------
// frasi pronte per dare atmosfera con un clic; si può sempre scrivere la propria
export const VOICE_PRESETS = {
  map: ['Il vento porta odore di cenere bagnata.', 'Qualcosa vi osserva dal buio tra gli alberi.', 'In lontananza, una lanterna si spegne.', 'Sentite passi alle vostre spalle. Poi più nulla.'],
  combat: ['Il nemico ringhia e vi gira attorno.', '«Nessuno di voi vedrà l\'alba.»', 'La cenere si alza in un vortice attorno alla battaglia.', 'Il nemico esita: ha paura.'],
  event: ['Il silenzio pesa come piombo.', 'Ogni scelta qui lascia un segno.'],
};
function renderVoice(app) {
  const s = app.state;
  const presets = VOICE_PRESETS[s.phase === 'combat' ? 'combat' : s.phase === 'event' ? 'event' : 'map'];
  return `<div class="mp-voice">
    <div class="mv-row"><input id="mSay" maxlength="200" placeholder="${app.ui.npcSpeak && app.ui.npc ? `🗣 Parla come ${esc(app.ui.npc.name)}...` : '🎭 Narra al tavolo... (Invio)'}" value="${esc(app.ui.mSay || '')}" data-uikey="mSay"><button data-act="msay" title="Mostra la frase a tutti">Narra</button></div>
    <div class="mv-presets">${presets.map((t) => `<button class="chip" data-act="msay" data-text="${esc(t)}" title="Narra questa frase">${esc(t)}</button>`).join('')}</div>
  </div>`;
}

// la narrazione arriva a tutti come un cartiglio in stile libro
export function showMasterSay(app) {
  const say = app.state?.master?.say;
  if (app.ui.saySeq == null) { app.ui.saySeq = say?.seq || 0; return; }
  if (!say || say.seq <= app.ui.saySeq) return;
  app.ui.saySeq = say.seq;
  let box = document.getElementById('mastersay');
  if (!box) { box = document.createElement('div'); box.id = 'mastersay'; document.getElementById('ui').appendChild(box); }
  box.innerHTML = `<div class="say-k">${say.as ? (say.as.startsWith('🔎') ? esc(say.as) : `🗣 ${esc(say.as)}`) : '🎭 Il Master narra'}</div><div class="say-t">${esc(say.text)}</div>`;
  box.classList.remove('show'); void box.offsetWidth; box.classList.add('show');
  clearTimeout(app.ui.sayT);
  app.ui.sayT = setTimeout(() => box.classList.remove('show'), 4500 + say.text.length * 45);
}
