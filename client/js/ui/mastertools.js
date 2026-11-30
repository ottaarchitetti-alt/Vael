// Strumenti del Master ispirati alla Guida del Dungeon Master: prove improvvisate, Ispirazione, ricompense,
// tiri segreti, PNG al volo, orologi di progresso, schermo con agganci e note, riepilogo, costruttore di incontri
import { MASTER, CHECK_OUTCOMES, encounterRating, DIFFICULTIES, ENCOUNTER_MAX, NPC_NAMES, NPC_TRAITS, NPC_VOICES, stanceOf } from '/shared/data/master.js';
import { ENEMIES } from '/shared/data/enemies.js';
import { ITEMS } from '/shared/data/items.js';
import { STAT_NAMES } from '/shared/rules.js';
import { esc } from './util.js';

const turnOf = (s) => (s.phase === 'map' && (s.travel?.stage === 'master' || s.travel?.stage === 'dawn') ? s.travel.stage : null);
const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
const heroChips = (app, key, heroes, extra = () => '') => {
  const cur = app.ui[key] && heroes.some((h) => h.id === app.ui[key]) ? app.ui[key] : heroes[0]?.id;
  return { cur, html: heroes.map((h) => `<button class="chip ${h.id === cur ? 'sel' : ''}" data-act="mui" data-k="${key}" data-v="${h.id}">${esc(h.name)}${extra(h)}</button>`).join('') };
};

// ---------------- Tavolo: prova improvvisata, Ispirazione, ricompense, tiro segreto ----------------
export function renderTableTab(app) {
  const s = app.state, m = s.master, ui = app.ui;
  const alive = s.heroes.filter((h) => h.alive);
  const turn = turnOf(s);
  const canCheck = turn && !(turn === 'master' && s.travel.masterUsed) && m.trame >= MASTER.checkCost;
  const chk = heroChips(app, 'mChkHero', alive);
  const stats = Object.entries(STAT_NAMES).map(([k, n]) => opt(k, ui.mChkStat || 'str', n)).join('');
  const outs = (key, def) => Object.entries(CHECK_OUTCOMES).map(([k, o]) => opt(k, ui[key] || def, o.name)).join('');
  const insp = heroChips(app, 'mInspHero', alive, (h) => (h.inspired ? ' ✨' : ''));
  const inspLeft = MASTER.inspirePerDay - (m.inspToday || 0);
  const rew = heroChips(app, 'mRewHero', alive);
  const maxTier = Math.min(4, (s.act || 1) + 1);
  const items = Object.entries(ITEMS).filter(([, d]) => d.slot === 'use' || d.tier <= maxTier).map(([k, d]) => opt(k, ui.mItem || 'pozione', `${d.icon || ''} ${d.name}${d.slot === 'use' ? '' : ` (liv. ${d.tier})`}`)).join('');
  const sec = heroChips(app, 'mSecHero', alive);
  const secret = m.secret ? `<div class="mt-secret">🎲 ${esc(m.secret.name)} · ${esc(STAT_NAMES[m.secret.stat])}: <b>${m.secret.nat}</b> ${m.secret.bonus >= 0 ? '+' : '−'} ${Math.abs(m.secret.bonus)} = <b>${m.secret.total}</b></div>` : '';
  return `
  <div class="mt-sec"><h4>🎲 Prova improvvisata <small>${MASTER.checkCost} Trama · nel tuo turno</small></h4>
    <div class="mt-row"><span>Chi</span><div>${chk.html}</div></div>
    <div class="mt-row"><span>Prova</span><select data-uikey="mChkStat">${stats}</select><input type="number" min="5" max="25" value="${esc(ui.mDc || 12)}" data-uikey="mDc" id="mDc" class="mt-dc" title="Classe Difficoltà: 5 facilissima, 10 facile, 15 media, 20 difficile, 25 quasi impossibile"></div>
    <div class="mt-row"><span>Dado</span><select data-uikey="mAdv">${opt(0, ui.mAdv || 0, 'Normale')}${opt(1, ui.mAdv, 'Con vantaggio (2d20, il migliore)')}${opt(-1, ui.mAdv, 'Con svantaggio (2d20, il peggiore)')}</select></div>
    <div class="mt-row"><span>Riesce</span><select data-uikey="mOk">${outs('mOk', 'oro')}</select></div>
    <div class="mt-row"><span>Fallisce</span><select data-uikey="mKo">${outs('mKo', 'danno')}</select></div>
    <input id="mChkText" maxlength="160" placeholder="Cosa succede? (es. «Il ponte cede sotto {eroe}»)" value="${esc(ui.mChkText || '')}" data-uikey="mChkText">
    <div class="btnrow"><button class="primary" data-act="mcheck" data-hero="${chk.cur || ''}" ${canCheck ? '' : 'disabled'} title="${canCheck ? '' : 'Nel tuo turno sulla mappa, con almeno 1 Trama'}">🎲 Chiedi la prova</button></div>
  </div>
  <div class="mt-sec"><h4>✨ Ispirazione <small>${inspLeft}/${MASTER.inspirePerDay} oggi</small></h4>
    <p class="mt-hint">Premia una scelta coerente con gli agganci dell'eroe: avrà vantaggio sulla prossima prova.</p>
    <div class="mt-row"><span>Chi</span><div>${insp.html}</div></div>
    <input id="mInspText" maxlength="120" placeholder="Perché? (facoltativo)" value="${esc(ui.mInspText || '')}" data-uikey="mInspText">
    <div class="btnrow"><button data-act="minspire" data-hero="${insp.cur || ''}" ${inspLeft > 0 && !alive.find((h) => h.id === insp.cur)?.inspired ? '' : 'disabled'}>✨ Dai l'Ispirazione</button></div>
  </div>
  ${!stanceOf(s).gifts ? '<div class="mt-sec"><h4>🎁 Ricompense su misura</h4><p class="mt-hint">Da Avversario non fai doni: il gruppo guadagna la <b>taglia</b> (+25% XP e oro) sulle battaglie che scateni.</p></div>' : `<div class="mt-sec"><h4>🎁 Ricompense su misura <small>doni oggi ${m.giftsToday || 0}/${stanceOf(s).giftsPerDay}</small></h4>
    <p class="mt-hint">Ogni dono fa avanzare la Cenere Marea (+2% per Trama; la tappa +6%).</p>
    <div class="mt-row"><span>Per</span><div>${rew.html}</div></div>
    <div class="mt-row"><span>Dono</span><select data-uikey="mItem">${items}</select></div>
    <div class="btnrow"><button data-act="mreward" data-kind="item" data-hero="${rew.cur || ''}" ${s.phase === 'map' && m.trame >= MASTER.rewardCost && m.rewardDay !== s.day ? '' : 'disabled'} title="${MASTER.rewardCost} Trame, una al giorno">🎁 Dona (${MASTER.rewardCost} Trame)</button>
      <button data-act="mreward" data-kind="level" ${s.phase === 'map' && !m.milestones?.[s.act] ? '' : 'disabled'} title="Progressione a tappe: una per atto">🏅 Tappa: +1 livello</button></div>
  </div>`}
  <div class="mt-sec"><h4>🙈 Tiro segreto <small>lo vedi solo tu</small></h4>
    <div class="mt-row"><span>Chi</span><div>${sec.html}</div></div>
    <div class="mt-row"><span>Prova</span><select data-uikey="mSecStat">${Object.entries(STAT_NAMES).map(([k, n]) => opt(k, ui.mSecStat || 'luk', n)).join('')}</select><button data-act="msecret" data-hero="${sec.cur || ''}">Tira</button></div>
    ${secret}
  </div>`;
}

// ---------------- Voce: PNG al volo e riepilogo ----------------
export function renderNpcAndRecap(app) {
  const ui = app.ui, m = app.state.master;
  const npc = ui.npc;
  return `
  <div class="mt-sec"><h4>🗣 PNG al volo</h4>
    ${npc ? `<div class="mt-npc"><b>${esc(npc.name)}</b> — ${esc(npc.trait)}, ${esc(npc.voice)}.</div>
      <label class="mt-check"><input type="checkbox" data-act="mnpcspeak" ${ui.npcSpeak ? 'checked' : ''}> Narra come <b>${esc(npc.name)}</b></label>` : '<p class="mt-hint">Un nome, un carattere e una voce per chiunque il gruppo incontri.</p>'}
    <div class="btnrow"><button data-act="mnpc">🎲 ${npc ? 'Un altro PNG' : 'Nuovo PNG'}</button></div>
  </div>
  <div class="mt-sec"><h4>📖 Nella puntata precedente…</h4>
    <textarea id="mRecap" rows="3" maxlength="800" placeholder="Riassumi la sessione: comparirà a tutti alla ripresa." data-uikey="mRecap">${esc(ui.mRecap ?? m.recap?.text ?? '')}</textarea>
    <div class="btnrow"><button data-act="mrecap">📖 Mostra a tutti</button></div>
  </div>`;
}
export function randomNpc() {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  return { name: pick(NPC_NAMES), trait: pick(NPC_TRAITS), voice: pick(NPC_VOICES) };
}

// ---------------- Orologi di progresso ----------------
export function clockSvg(c, size = 34) {
  const r = size / 2 - 2, cx = size / 2, cy = size / 2;
  const seg = (i) => {
    const a0 = (i / c.size) * Math.PI * 2 - Math.PI / 2, a1 = ((i + 1) / c.size) * Math.PI * 2 - Math.PI / 2;
    const p = (a) => `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
    return `<path d="M${cx},${cy} L${p(a0)} A${r},${r} 0 0 1 ${p(a1)} Z" class="${i < c.fill ? 'on' : ''}"/>`;
  };
  return `<svg class="clock" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-label="${esc(c.name)} ${c.fill} su ${c.size}">${Array.from({ length: c.size }, (_, i) => seg(i)).join('')}</svg>`;
}
export function renderClocksPublic(clocks) {
  if (!clocks?.length) return '';
  return `<div class="clocks">${clocks.map((c) => `<div class="clk ${c.fill >= c.size ? 'full' : ''}" title="${esc(c.name)}: ${c.fill}/${c.size}">${clockSvg(c, 28)}<span>${esc(c.name)}<small>${c.fill}/${c.size}</small></span></div>`).join('')}</div>`;
}
export function renderClocksTab(app) {
  const m = app.state.master, ui = app.ui;
  return `<div class="mt-sec"><h4>⏳ Orologi di progresso <small>li vedono tutti</small></h4>
    <p class="mt-hint">Una minaccia che avanza («La pattuglia vi cerca») o un obiettivo da completare. Riempi uno spicchio quando la storia lo merita.</p>
    ${(m.clocks || []).map((c) => `<div class="mt-clock">${clockSvg(c, 34)}<b>${esc(c.name)}</b><small>${c.fill}/${c.size}</small>
      <button class="ghost small" data-act="mclock" data-op="tick" data-id="${c.id}" data-d="-1" title="Togli uno spicchio">−</button><button class="small" data-act="mclock" data-op="tick" data-id="${c.id}" data-d="1" title="Riempi uno spicchio">+</button><button class="ghost small" data-act="mclock" data-op="del" data-id="${c.id}" title="Elimina">✕</button></div>`).join('') || '<p class="muted small">Nessun orologio.</p>'}
    ${(m.clocks?.length || 0) < MASTER.clocksMax ? `<div class="mt-row"><input id="mClockName" maxlength="40" placeholder="Nome (es. Il rituale si compie)" value="${esc(ui.mClockName || '')}" data-uikey="mClockName"><select data-uikey="mClockSize">${[4, 6, 8].map((n) => opt(n, ui.mClockSize || 6, `${n} spicchi`)).join('')}</select><button data-act="mclock" data-op="add">Aggiungi</button></div>` : ''}
  </div>`;
}

// ---------------- Schermo del Master: agganci degli eroi e note private ----------------
export function renderScreenTab(app) {
  const s = app.state, m = s.master;
  return `<div class="mt-sec"><h4>📜 Agganci degli eroi</h4>
    <p class="mt-hint">Ideale, legame e difetto: costruisci scene su misura e premia con l'Ispirazione chi li interpreta.</p>
    ${s.heroes.map((h) => `<div class="mt-hook"><b>${esc(h.name)}</b>${h.inspired ? ' ✨' : ''}${h.alive ? '' : ' <small>(caduto)</small>'}
      ${h.hooks ? `<div><i>Ideale:</i> ${esc(h.hooks.ideale)}</div><div><i>Legame:</i> ${esc(h.hooks.legame)}</div><div><i>Difetto:</i> ${esc(h.hooks.difetto)}</div>` : '<div class="muted small">Nessun aggancio.</div>'}</div>`).join('')}
  </div>
  <div class="mt-sec"><h4>🗒 Note private</h4>
    <textarea id="mNotes" rows="4" maxlength="2000" placeholder="Segreti, nomi, piani: le vedi solo tu." data-uikey="mNotes">${esc(app.ui.mNotes ?? m.notes ?? '')}</textarea>
    <div class="btnrow"><button data-act="mnotes">💾 Salva le note</button></div>
  </div>`;
}

// ---------------- Costruttore di incontri (dentro la carta Combattimento) ----------------
export function encounterPoolClient(act) { return Object.entries(ENEMIES).filter(([, d]) => d.act === act && !d.boss && !d.tutorial).map(([id]) => id); }
export function renderEncounterBuilder(app) {
  const s = app.state, ui = app.ui;
  const chosen = ui.mEnc || [];
  const r = encounterRating(s.heroes.filter((h) => h.alive).map((h) => h.level), s.act, chosen.map((id) => ENEMIES[id].xp));
  const bar = DIFFICULTIES.map((d) => `<i style="--dc:${d.color}" class="${r.diff?.id === d.id ? 'on' : ''}" title="${d.name}: ${d.cost} Trame">${d.name}</i>`).join('');
  return `<div class="mt-build">
    <div class="mt-row"><span>Nemici</span><div>${encounterPoolClient(s.act).map((id) => `<button class="chip" data-act="menc" data-op="add" data-id="${id}" ${chosen.length >= ENCOUNTER_MAX ? 'disabled' : ''} title="XP ${ENEMIES[id].xp}">+ ${esc(ENEMIES[id].name)}${ENEMIES[id].elite ? ' ★' : ''}</button>`).join('')}</div></div>
    <div class="mt-row"><span>Scelti</span><div>${chosen.length ? chosen.map((id, i) => `<button class="chip sel" data-act="menc" data-op="del" data-i="${i}" title="Togli">${esc(ENEMIES[id].name)} ✕</button>`).join('') : '<small class="muted">Nessuno: si usa la carta così com\'è.</small>'}</div></div>
    ${chosen.length ? `<div class="mt-diff">${bar}</div><div class="mt-hint">Valore ${r.value} su budget ${r.budget} · ${r.allowed ? `difficoltà <b>${r.diff.name}</b> · costo <b>${r.cost} Trame</b>` : '<b class="bad">oltre Mortale: togli qualche nemico</b>'}${mortalWhy(s, r) ? ` · <b class="bad">${esc(mortalWhy(s, r))}</b>` : ''}</div>` : ''}
  </div>`;
}
export const encounterInfo = (app) => {
  const s = app.state, chosen = app.ui.mEnc || [];
  if (!chosen.length) return null;
  const r = encounterRating(s.heroes.filter((h) => h.alive).map((h) => h.level), s.act, chosen.map((id) => ENEMIES[id].xp));
  return { ...r, stanceWhy: mortalWhy(s, r) };
};
// il lato del Master limita gli incontri «Mortale»
function mortalWhy(s, r) {
  if (r.diff?.id !== 'mortale') return null;
  const st = stanceOf(s);
  if (!st.mortalPerAct) return `Da ${st.name} niente incontri «Mortale»`;
  if ((s.master?.mortal?.[s.act] || 0) >= st.mortalPerAct) return 'Hai già usato l’incontro «Mortale» di questo atto';
  return null;
}

// ---------------- «Nella puntata precedente»: compare a tutti quando il Master lo pubblica ----------------
export function showRecap(app) {
  const rc = app.state?.master?.recap;
  if (!rc) return;
  let seen = 0;
  try { seen = Number(sessionStorage.getItem('vael_recap') || 0); } catch {}
  if (rc.seq <= seen || app.ui.recapOpen === rc.seq) return;
  // il Master l'ha appena scritto: non serve mostrarglielo
  if (app.state.master.pid === app.me?.playerId) { try { sessionStorage.setItem('vael_recap', rc.seq); } catch {} return; }
  app.ui.recapOpen = rc.seq;
  let box = document.getElementById('masterrecap');
  if (!box) { box = document.createElement('div'); box.id = 'masterrecap'; document.getElementById('ui').appendChild(box); }
  box.innerHTML = `<div class="recap-box"><div class="recap-k">📖 Nella puntata precedente…</div><div class="recap-t">${esc(rc.text).replace(/\n/g, '<br>')}</div><button class="primary" data-act="recap_close" data-seq="${rc.seq}">Riprendiamo</button></div>`;
  box.classList.add('show');
}
