// Lobby: invito, giocatori, creazione eroi, avvio/caricamento
import { CLASSES, SKILLS } from '/shared/data/classes.js';
import { TRAITS, LOOK, HERO_NAMES, HAIR_STYLES, BEARDS, ACCESSORIES, DEFAULT_LOOK } from '/shared/data/heroes.js';
import { LORE } from '/shared/data/mythic.js';
import { STANCES, DEFAULT_STANCE } from '/shared/data/master.js';
import { heroDerived, STAT_ABBR, STATS, MAX_HEROES } from '/shared/rules.js';
import { heroPortrait, heroStrip } from '../render/rig.js';
import { esc, nl2p } from './util.js';

export function renderLobby(app) {
  const { state, players, me, ui } = app;
  const d = ui.draft ||= { name: HERO_NAMES[Math.floor(Math.random() * HERO_NAMES.length)], cls: 'lama', look: { ...DEFAULT_LOOK, skin: LOOK.skin[1], hair: LOOK.hair[1] } };
  d.look ||= { ...DEFAULT_LOOK };
  const preview = { cls: d.cls, look: d.look, transforms: [], equip: {}, level: 1, talents: [], traits: [], bonusStats: {} };
  const cls = CLASSES[d.cls];
  const der = heroDerived(preview, null);
  const inv = app.invite || {};
  const isHost = me?.isHost;
  const full = state.heroes.length >= MAX_HEROES;
  const myHeroes = state.heroes.filter((h) => h.owner === me?.playerId).length;
  const local = state.mode === 'local';
  // modalità Master: un giocatore racconta e non guida eroi
  const masterMode = state.goal === 'master';
  const mst = state.master;
  const mstP = mst && players.find((p) => p.id === mst.pid);
  const iAmMaster = !!mst && mst.pid === me?.playerId;

  const invite = `
    <div class="panel invite">
      <h3>Invita i compagni</h3>
      <div class="code">Codice stanza <b>${esc(app.code || inv.code || '----')}</b></div>
      ${inv.publicUrl ? `<div class="link"><span class="tag ok">Internet</span><input readonly value="${esc(inv.publicUrl)}/?code=${esc(inv.code)}"><button data-act="copy" data-text="${esc(inv.publicUrl)}/?code=${esc(inv.code)}">Copia</button></div>${inv.tunnelInfo ? `<small class="muted">${esc(inv.tunnelInfo)}</small>` : ''}`
        : inv.tunnelState === 'starting' ? '<div class="muted">Apertura del tunnel Internet in corso...</div>'
          : `<div class="muted small">Per giocare via Internet avvia l'host con <code>npm run host</code> (o <code>avvia-online.bat</code>).${inv.tunnelState === 'error' ? `<br><span class="bad">Tunnel non riuscito: ${esc(inv.tunnelInfo)}</span>` : ''}</div>`}
      ${(inv.lan || []).map((u) => `<div class="link"><span class="tag">LAN</span><input readonly value="${esc(u)}/?code=${esc(inv.code)}"><button data-act="copy" data-text="${esc(u)}/?code=${esc(inv.code)}">Copia</button></div>`).join('')}
    </div>`;

  const plist = `
    <div class="panel players">
      <h3>Compagnia (${players.filter((p) => p.connected).length})</h3>
      ${players.map((p) => `<div class="pl ${p.connected ? '' : 'off'}"><span class="dot" style="background:${p.color}"></span>${esc(p.name)}${p.isHost ? ' <span class="tag">host</span>' : ''}${mst?.pid === p.id ? ' <span class="tag master">🎭 Master</span>' : ''}${p.id === me?.playerId ? ' <span class="tag you">tu</span>' : ''}</div>`).join('')}
    </div>`;

  const classCards = Object.values(CLASSES).map((c) => `
    <button class="cls-card ${c.id === d.cls ? 'sel' : ''}" data-act="draft" data-k="cls" data-v="${c.id}" style="--cc:${c.look.cloak}">
      <img src="${heroPortrait({ cls: c.id, look: d.look, transforms: [], equip: {} }, 2)}" alt="">
      <b>${c.icon} ${c.name}</b><small>${c.role}</small>
    </button>`).join('');

  const swatches = (k, arr) => arr.map((col) => `<button class="sw ${d.look[k] === col ? 'sel' : ''} ${col ? '' : 'sw-cls'}" style="background:${col || cls.look.cloak}" data-act="look" data-k="${k}" data-v="${col}" title="${col || 'Colore della classe'}">${col ? '' : '◆'}</button>`).join('');
  const chips = (k, obj) => Object.entries(obj).map(([id, label]) => `<button class="chip ${d.look[k] === id ? 'sel' : ''}" data-act="look" data-k="${k}" data-v="${id}">${esc(label)}</button>`).join('');
  const anims = [['idle', 'Riposo'], ['walk', 'Cammino'], ['attack', 'Attacco'], ['cast', 'Magia'], ['guard', 'Guardia'], ['hurt', 'Colpito']];
  const an = ui.previewAnim || 'idle';
  const SC = 4;
  const st = heroStrip(preview, an, an === 'guard' ? 1 : 12, SC); // fotogrammi presi dalla marionetta animata

  // il lato del Master: con il gruppo (Alleato) o contro (Avversario); lo scelgono il Master o l'host
  const stance = state.masterStance || DEFAULT_STANCE;
  const canStance = iAmMaster || isHost;
  const stancePick = `<div class="m-stance">
      <div class="ms-pick">${Object.entries(STANCES).map(([k, st]) => `<button class="ms-opt ${stance === k ? 'sel' : ''}" style="--sc:${st.color}" data-act="master_stance" data-stance="${k}" ${canStance ? '' : 'disabled'} title="${esc(st.short)}"><b>${st.icon} ${st.name}</b><small>${esc(st.short)}</small></button>`).join('')}</div>
      <ul class="ms-rules">${STANCES[stance].rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
      ${canStance ? '' : '<p class="muted small">Il lato lo scelgono il Master o l’host.</p>'}
    </div>`;
  const masterRole = masterMode ? `
    <div class="panel master-role">
      <h3>🎭 Il Master</h3>
      ${mstP ? `<p><b style="color:${mstP.color}">${esc(mstP.name)}</b> racconta la storia${mstP.connected ? '' : ' <span class="muted">(disconnesso)</span>'}.</p>` : '<p class="muted">Nessun Master. Uno di voi deve prendere il ruolo: non guiderà eroi, ma sceglierà eventi, battaglie e terreni.</p>'}
      ${iAmMaster ? '<button data-act="master_release">Lascia il ruolo</button>'
        : !mstP || !mstP.connected ? `<button class="primary" data-act="master_claim" ${myHeroes ? 'disabled title="Rimuovi prima i tuoi eroi"' : ''}>🎭 Diventa Master</button>${myHeroes ? '<p class="muted small">Il Master non guida eroi: rimuovi prima i tuoi.</p>' : ''}`
          : isHost ? '<button class="ghost" data-act="master_release">Togli il ruolo</button>' : ''}
      ${stancePick}
      <p class="muted small">Un solo Master per stanza, fino a 4 eroi per il gruppo.</p>
    </div>` : '';

  const masterDesk = `
    <div class="panel creator master-desk">
      <h3>🎭 Il tavolo del Master</h3>
      <p>Non guidi eroi: racconti. Durante il viaggio hai una <b>mano di carte</b> pescate da quattro mazzi e le giochi spendendo <b>Trame</b>.</p>
      <ul class="m-rules">
        <li><b>📜 Evento</b> — una scena con scelte e prove sull'eroe che scegli (2 Trame).</li>
        <li><b>⚔ Combattimento</b> — una battaglia contro l'eroe scelto e i compagni entro 3 caselle; scegli tu lo sfondo (2–3 Trame, una al giorno).</li>
        <li><b>⛰ Terreno</b> — cambia il bioma di una casella o di un'area: clicchi la casella sulla mappa; in battaglia cambia lo sfondo (1–2 Trame).</li>
        <li><b>✶ Imprevisto</b> — doni e sventure immediati (1–2 Trame).</li>
      </ul>
      <p>Hai <b>3 Trame</b> all'inizio e ne guadagni <b>3 a ogni alba</b> (al massimo 6); a ogni alba peschi fino ad avere <b>5 carte</b>. Il mazzo pende secondo l'atto, la Cenere Marea, il bioma dove si trova l'eroe di turno e lo stato del gruppo: con pochi PV arrivano più carte di riposo e meno battaglie.</p>
      <p>Sulla mappa giochi nel <b>tuo turno</b>: all'alba prepari la giornata (Terreno, Imprevisti, trappole nascoste) e dopo ogni eroe puoi reagire con una carta o passare.</p>
      ${stance === 'contro' ? '<p>Giochi <b>contro il gruppo</b>: in battaglia <b>comandi tu i nemici</b> (45 secondi per turno, poi agiscono d’istinto) e dai ai boss le <b>azioni leggendarie</b>.</p>' : '<p>Giochi <b>con il gruppo</b>: in battaglia i nemici combattono da soli, tu guidi la storia e scegli quando concedere un dono, sapendo che ogni dono fa avanzare la Cenere Marea.</p>'}
      <p>Con la <b>voce del Master</b> narri frasi che compaiono a tutto il tavolo. Il lato che hai scelto si vede nel riquadro «Il Master» qui a fianco.</p>
      <p>Nel pannello trovi anche gli strumenti di un vero master: <b>prove improvvisate</b> con vantaggio e svantaggio, <b>Ispirazione</b>, <b>costruttore di incontri</b>, <b>orologi di progresso</b>, PNG al volo, ricompense su misura, tiri segreti e note. Ai boss dai tu le <b>azioni leggendarie</b>.</p>
      <p class="muted small">${stance === 'contro' ? 'Gli incontri casuali sono spenti: le battaglie le scegli tu.' : 'Gli agguati notturni restano attivi come nella campagna classica.'} Vedi tutta la mappa, anche dove il gruppo non è ancora arrivato.</p>
    </div>`;

  const creator = `
    <div class="panel creator">
      <h3>Forgia un Viandante</h3>
      <div class="cls-grid">${classCards}</div>
      <div class="creator-body">
        <div class="preview">
          <div class="anim-preview" style="--w:${st.w}px;--h:${st.h}px;--n:${st.n};--sw:${st.w * st.n}px;--dur:${st.dur}s;background-image:url(${st.url})"></div>
          <div class="anim-btns">${anims.map(([k, n]) => `<button class="chip ${an === k ? 'sel' : ''}" data-act="preview_anim" data-a="${k}">${n}</button>`).join('')}</div>
          <button class="ghost" data-act="look_random" title="Aspetto casuale">🎲 Aspetto casuale</button>
        </div>
        <div class="cinfo">
          <label>Nome <input id="heroName" maxlength="18" value="${esc(d.name)}" data-draft="name"></label>
          <div class="look-ed">
            <div class="sw-row"><span>Pelle</span><div>${swatches('skin', LOOK.skin)}</div></div>
            <div class="sw-row"><span>Occhi</span><div>${swatches('eyes', LOOK.eyes)}</div></div>
            <div class="sw-row"><span>Capelli</span><div>${swatches('hair', LOOK.hair)}</div></div>
            <div class="sw-row"><span>Taglio</span><div>${chips('hairStyle', HAIR_STYLES)}</div></div>
            <div class="sw-row"><span>Barba</span><div>${chips('beard', BEARDS)}</div></div>
            <div class="sw-row"><span>Copricapo</span><div>${chips('acc', ACCESSORIES)}</div></div>
            <div class="sw-row"><span>Abiti</span><div>${swatches('cloth', LOOK.cloth)}</div></div>
          </div>
          <p class="cdesc">${esc(cls.desc)}</p>
          <div class="statline">${STATS.map((st) => `<span><small>${STAT_ABBR[st]}</small>${der.stats[st]}</span>`).join('')}<span><small>PV</small>${der.maxHp}</span><span><small>PM</small>${der.maxMp}</span></div>
          <div class="skills-mini">${cls.skills.map(([id, l]) => `<span title="${esc(SKILLS[id].desc)}">${esc(SKILLS[id].name)} <small>Lv${l}</small></span>`).join('')}</div>
          <div class="subs">${cls.subclasses.map((sb) => `<div><b>${esc(sb.name)}</b> <small>(Lv3)</small> — ${esc(sb.desc)}</div>`).join('')}</div>
          <button class="primary" data-act="create_hero" ${full ? 'disabled' : ''}>${full ? 'Gruppo al completo' : 'Crea eroe'}</button>
          ${ui.legends?.length ? `<details class="legends"><summary>Richiama una Leggenda (${ui.legends.length})</summary>${ui.legends.map((l) => `<div class="leg"><b>${esc(l.name)}</b> ${esc(CLASSES[l.cls]?.name)} — <i>${esc(l.title || '')}</i> <button data-act="legend" data-id="${esc(l.id)}" ${full ? 'disabled' : ''}>Richiama</button></div>`).join('')}</details>` : ''}
        </div>
      </div>
    </div>`;

  const party = `
    <div class="panel partylist">
      <h3>Il Gruppo (${state.heroes.length}/${MAX_HEROES})</h3>
      ${state.heroes.length ? '' : `<p class="muted">${local ? 'Nessun eroe. Creane da 1 a 4: li guiderai tutti tu.' : 'Nessun eroe. Ogni giocatore crea il proprio (con meno di 4 giocatori potete crearne più di uno a testa).'}</p>`}
      ${state.heroes.map((h) => {
        const owner = players.find((p) => p.id === h.owner);
        const mine = h.owner === me?.playerId;
        return `<div class="ph">
          <img src="${heroPortrait(h, 2)}" alt="">
          <div><b>${esc(h.name)}</b>${h.legend ? ' <span class="tag gold">Leggenda</span>' : ''}<br><small>${CLASSES[h.cls].name} · ${h.age} anni · <span style="color:${owner?.color || '#aaa'}">${esc(owner?.name || h.ownerName)}</span></small>
          <div class="traits">${h.traits.map((t) => `<span class="trait" title="${esc(TRAITS[t].desc)}">${esc(TRAITS[t].name)}</span>`).join('')}</div></div>
          <div class="ph-btns">
            ${mine && !h.legend ? '<button data-act="reroll_traits" data-hero="' + h.id + '" title="Rigenera tratti">🎲</button>' : ''}
            ${isHost ? `<select data-act-change="assign_hero" data-hero="${h.id}">${players.map((p) => `<option value="${p.id}" ${p.id === h.owner ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}
            ${mine || isHost ? `<button data-act="delete_hero" data-hero="${h.id}" title="Rimuovi">✕</button>` : ''}
          </div>
        </div>`;
      }).join('')}
      ${isHost ? `
        <div class="host-ctrl">
          <div class="goal-pick">${[['campaign', '📜 Campagna', 'La storia in 3 atti'], ['master', '🎭 Master', 'La campagna raccontata da un Master'], ['abyss', '🕳 Abisso', 'Piani infiniti di battaglie']].map(([g, n, t]) => `<button class="chip ${(state.goal || 'campaign') === g ? 'sel' : ''}" data-act="set_goal" data-goal="${g}" title="${t}">${n}</button>`).join('')}</div>
          <button class="primary big" data-act="start" ${state.heroes.length && (!masterMode || mstP?.connected) ? '' : 'disabled'}>${state.goal === 'abyss' ? '🕳 Scendi nell’Abisso' : masterMode ? '🎭 Inizia la storia' : '⚔ Inizia la campagna'}</button>
          ${masterMode && !mstP ? '<p class="muted small">Serve un Master per iniziare.</p>' : ''}
          <button data-act="show_saves">📂 Carica partita</button>
          ${ui.saves ? `<div class="saves">${ui.saves.length ? ui.saves.map((s) => `<div class="save"><div><b>${esc(s.name)}</b><br><small>Atto ${s.act} · giorno ${s.day} · ${new Date(s.date).toLocaleString('it-IT')}</small><br><small class="muted">${esc(s.heroes)}</small></div><button data-act="load" data-file="${esc(s.file)}">Carica</button></div>`).join('') : '<p class="muted">Nessun salvataggio.</p>'}</div>` : ''}
        </div>` : `<p class="muted">In attesa che l'host avvii la campagna${myHeroes ? '' : ' — crea il tuo eroe!'}</p>`}
    </div>`;

  return `
    <div class="lobby">
      <div class="lobby-head">
        ${isHost ? '<button class="ghost back-menu" data-act="to_menu">◂ Menu principale</button>' : ''}
        <h1>Ceneri di Vael</h1>
        <div class="subtitle">${state.goal === 'abyss' ? '🕳 Abisso Senza Fondo — ' : masterMode ? '🎭 Gioco con il Master — ' : ''}${local ? '🏠 Campagna locale — tutti gli eroi si giocano da questo PC' : '🌐 Campagna online — un gioco di ruolo cooperativo nel crepuscolo eterno'}</div>
      </div>
      <div class="lobby-grid">
        <div class="col">${local ? '<div class="panel"><h3>Campagna locale</h3><p class="small">Crea da 1 a 4 eroi: li guiderai tutti tu. In battaglia agiscono uno alla volta secondo la velocità, e nel viaggio assegni i dadi un eroe alla volta.</p><p class="muted small">Per giocare con altre persone torna al menu e scegli «Campagna online».</p></div>' : invite + plist + masterRole}<div class="panel lore"><h3>Il Mondo</h3><div class="lore-text">${nl2p(LORE)}</div></div></div>
        <div class="col wide">${iAmMaster ? masterDesk : creator}</div>
        <div class="col">${party}</div>
      </div>
    </div>`;
}
