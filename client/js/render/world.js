// Diorama esagonale HD-2D della mappa di viaggio
import { THREE, texFromCanvas } from './engine.js';
import { heroDef, heroPortrait } from './rig.js';
import { renderHero, heroPoses, FRAME } from './pix3d.js';
import { tileTexture, sideTexture, mix, poiPin, POI_COL, glowTexture } from './pixel.js';
import { BIOMES, ACTS } from '/shared/data/mythic.js';
import { prop, animateProp } from './props.js';
import { hkey, neighbors } from '/shared/rules.js';

const SQ3 = Math.sqrt(3);
const PX = 0.046; // dimensione di un pixel in unità mondo
// le caselle inesplorate mantengono la loro altezza (un po' ribassata): si intuisce la forma del mondo
// Mappa in scala: caselle, rilievi e distanze sono S volte più grandi, gli eroi restano della stessa misura.
// Gli oggetti (alberi, case, rocce) crescono di DS: una casa è circa il doppio di un eroe.
export const S = 5;
const DS = 3;
const WALK_SPEED = 1.6 * S; // unità mondo al secondo: circa una casella al secondo
export const tileTop = (t) => (t.rev ? 0.08 + t.h * 0.5 : 0.06 + t.h * 0.42) * S;
export const hexPos = (q, r) => new THREE.Vector3(SQ3 * (q + r / 2) * S, 0, 1.5 * r * S);
// Visuale isometrica: camera ortografica ruotata di 45° attorno alla verticale e inclinata di ~35°
// L'angolo orizzontale (yaw) si può ruotare: Q/E a scatti di 90°, tasto destro trascinato per la rotazione libera
let YAW = Math.PI / 4;
export const mapYaw = () => YAW;
const ISO_PITCH = Math.atan(1 / Math.SQRT2);
const CAM_DIST = 24 * S;
const RIGHT = new THREE.Vector3(); // destra dello schermo sul terreno
const DOWN = new THREE.Vector3(); // basso dello schermo sul terreno
function setYaw(y) {
  YAW = y;
  RIGHT.set(Math.cos(y), 0, -Math.sin(y));
  DOWN.set(Math.sin(y), 0, Math.cos(y));
}
setYaw(YAW);

// raggio di ingombro alla base (unità mondo, scala 1) dei modelli 3D di props.js
const FOOT = { pine: 0.72, oak: 0.8, deadtree: 0.45, bush: 0.5, rock: 0.55, peak: 1.5, reed: 0.35, pillar: 0.34, flower: 0.18 };
const DETAIL = { prato: 'grass', bosco: 'grass', colline: 'grass', palude: 'water', acqua: 'water', monti: 'stone', rovine: 'stone', cenere: 'stone', bosco_morto: 'stone' };

// Segnalino a goccia sopra la testa di un eroe: ritratto in un cerchio, bordo oro se è di turno, grigio se è KO.
// Si vede attraverso gli oggetti e mantiene la stessa misura sullo schermo a ogni zoom.
const MARK_W = 128, MARK_H = 168;
const MARK_COL = { base: '#e8dcc0', act: '#ffc94a', ko: '#6a6470' };
function heroMarker(hero) {
  const c = document.createElement('canvas'); c.width = MARK_W; c.height = MARK_H;
  const tex = texFromCanvas(c);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true, fog: false }));
  sp.center.set(0.5, 0); // la punta della goccia indica l'eroe
  sp.renderOrder = 20;
  const img = new Image();
  let style = 'base';
  const draw = () => {
    const x = c.getContext('2d'), R = 52, cx = MARK_W / 2, cy = 58;
    x.clearRect(0, 0, MARK_W, MARK_H);
    const col = MARK_COL[style];
    // goccia: cerchio con la punta verso il basso
    x.beginPath();
    x.arc(cx, cy, R + 8, Math.PI * 0.78, Math.PI * 0.22);
    x.lineTo(cx, MARK_H - 4);
    x.closePath();
    x.fillStyle = col; x.fill();
    x.lineWidth = 4; x.strokeStyle = '#1a1220'; x.stroke();
    x.beginPath(); x.arc(cx, cy, R, 0, Math.PI * 2);
    x.fillStyle = style === 'ko' ? '#2a2630' : '#2a2038'; x.fill();
    if (img.complete && img.naturalWidth) {
      x.save(); x.clip();
      if (style === 'ko') x.filter = 'grayscale(1) brightness(.6)';
      x.imageSmoothingEnabled = false;
      x.drawImage(img, cx - R, cy - R, R * 2, R * 2);
      x.restore();
    }
    tex.needsUpdate = true;
  };
  img.onload = draw;
  img.src = heroPortrait(hero, 3);
  draw();
  sp.setStyle = (s) => { if (s !== style) { style = s; draw(); } };
  sp.dispose = () => { tex.dispose(); sp.material.dispose(); };
  return sp;
}

// ---------- eroi sulla mappa: atlante 8 direzioni × (riposo 2 + passo 4 + KO 1) ----------
const HERO_PX = 0.075; // unità mondo per pixel dello sprite: eroi leggibili anche nel diorama grande
const MAP_PITCH = 0.36; // inclinazione con cui l'eroe è «fotografato» per la mappa
function heroSprite8(hero) {
  const spec = heroDef(hero).pix;
  const { W, H, fy } = FRAME;
  const cols = 7;
  const atlas = document.createElement('canvas'); atlas.width = W * cols; atlas.height = H * 8;
  const ax = atlas.getContext('2d');
  const idle = heroPoses(spec, 'idle'), walk = heroPoses(spec, 'walk'), ko = heroPoses(spec, 'ko');
  const poses = [idle[0], idle[1], ...walk, ko[0]];
  for (let d = 0; d < 8; d++) poses.forEach((p, c) => ax.drawImage(renderHero(spec, p, (d * Math.PI) / 4, MAP_PITCH), c * W, d * H));
  const tex = texFromCanvas(atlas);
  tex.repeat.set(1 / cols, 1 / 8);
  // il piano è verticale e la camera guarda dall'alto: lo si allunga per compensare lo scorcio
  const stretch = 1 / Math.cos(ISO_PITCH);
  const w = W * HERO_PX, h = H * HERO_PX * stretch;
  const geo = new THREE.PlaneGeometry(w, h);
  geo.translate(0, h / 2 - (H - fy) * HERO_PX * stretch, 0);
  const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, metalness: 0, emissive: new THREE.Color('#ffffff'), emissiveMap: tex, emissiveIntensity: 0.55 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.5 });
  const g = new THREE.Group();
  g.add(mesh);
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.34, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.012;
  g.add(blob);
  g.mesh = mesh; g.blob = blob; g.rig = { h: 38 * HERO_PX * stretch };
  // le righe dell'atlante partono dall'alto, le coordinate della texture dal basso
  g.setFrame = (d, c) => { tex.offset.set(c / cols, 1 - (d + 1) / 8); };
  g.setFrame(1, 0);
  g.dispose = () => { tex.dispose(); mat.dispose(); geo.dispose(); };
  return g;
}

export class WorldView {
  constructor(engine) {
    this.engine = engine;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-10, 10, 6, -6, 0.5, 900);
    this.tilt = { focus: 0.5, band: 0.13, amount: 3.0 };
    this.target = new THREE.Vector3();
    this.camTarget = new THREE.Vector3();
    this.dist = 30;
    this.occRay = new THREE.Raycaster();
    this.faded = new Set(); // oggetti resi trasparenti perché coprono gli eroi
    this.yaw = this.yawGoal = YAW;
    this.animated = new Set(); // fiamme e cristalli che si animano
    this.poiMarkers = new Map(); // casella -> segnalino a spillo e anello a terra, che pulsano
    this.tiles = new Map(); // key -> {group, mesh, decor[], poi}
    this.mapId = null;
    this.mapV = -1;
    this.partySprites = [];
    this.lights = [];
    this.lightSources = [];
    this.onTileClick = null;
    this.onHover = null;
    this.reach = new Set();
    this.setupScene();
    this.setupInput();
  }

  setupScene() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight('#b8b0e0', '#4a3a30', 1.5);
    s.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffd8b0', 2.0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera; sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.near = 1; sc.far = 400;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.02;
    s.add(this.sun); s.add(this.sun.target);
    this.amb = new THREE.AmbientLight('#4a3a5a', 0.6); s.add(this.amb);
    this.tod = this.todGoal = 0.3; // ora del giorno, continua: parte intera = giorno, 0.25 alba, 0.5 mezzogiorno, 0.75 tramonto
    // pool di luci puntiformi (lanterne, fuochi, fari)
    for (let i = 0; i < 8; i++) { const l = new THREE.PointLight('#ffb547', 0, 7 * S, 1.6); s.add(l); this.lights.push(l); }
    // mare di nebbia sotto il diorama
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(400 * S, 400 * S), new THREE.MeshBasicMaterial({ color: '#1a1424' }));
    mist.rotation.x = -Math.PI / 2; mist.position.y = -0.7 * S;
    s.add(mist); this.mist = mist;
    // particelle: cenere che cade
    const N = 1400, SP = S * 0.6;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - 0.5) * 40 * SP; pos[i * 3 + 1] = Math.random() * 12 * SP; pos[i * 3 + 2] = (Math.random() - 0.5) * 30 * SP; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.ash = new THREE.Points(g, new THREE.PointsMaterial({ color: '#c8b8c8', size: 0.07, transparent: true, opacity: 0.7, depthWrite: false }));
    s.add(this.ash);
    // lucciole
    const F = 180, fp = new Float32Array(F * 3);
    for (let i = 0; i < F; i++) { fp[i * 3] = (Math.random() - 0.5) * 30 * S * 0.6; fp[i * 3 + 1] = 0.5 + Math.random() * 2; fp[i * 3 + 2] = (Math.random() - 0.5) * 22 * S * 0.6; }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    this.flies = new THREE.Points(fg, new THREE.PointsMaterial({ map: texFromCanvas(glowTexture('#ffe89a')), color: '#ffe89a', size: 0.35, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.add(this.flies);
    this.flyPhase = Array.from({ length: F }, () => Math.random() * 10);
    // evidenziazione esagoni
    const ringGeo = new THREE.RingGeometry(0.82 * S, 0.98 * S, 6); ringGeo.rotateX(-Math.PI / 2); ringGeo.rotateY(Math.PI / 6);
    this.hoverRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ffe8a0', transparent: true, opacity: 0.9, depthWrite: false }));
    // anello dell'eroe di turno
    const aGeo = new THREE.RingGeometry(0.3, 0.42, 24); aGeo.rotateX(-Math.PI / 2);
    this.activeRing = new THREE.Mesh(aGeo, new THREE.MeshBasicMaterial({ color: '#ffb547', transparent: true, opacity: 0.9, depthWrite: false }));
    this.activeRing.visible = false;
    this.hoverRing.visible = false; s.add(this.hoverRing); s.add(this.activeRing);
    const hexGeo = new THREE.CircleGeometry(0.9 * S, 6); hexGeo.rotateX(-Math.PI / 2); hexGeo.rotateY(Math.PI / 6);
    this.reachMesh = new THREE.InstancedMesh(hexGeo, new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.16, depthWrite: false }), 200);
    this.reachMesh.count = 0; s.add(this.reachMesh);
    const dotGeo = new THREE.SphereGeometry(0.2, 8, 6);
    this.pathMesh = new THREE.InstancedMesh(dotGeo, new THREE.MeshBasicMaterial({ color: '#fff2b0' }), 12);
    this.pathMesh.count = 0; s.add(this.pathMesh);
  }

  setupInput() {
    const el = this.engine.renderer.domElement;
    let down = null, moved = false;
    this.ray = new THREE.Raycaster();
    el.addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    el.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      // tasto destro o centrale: ruota la mappa; sinistro: sposta la visuale
      down = { x: e.clientX, y: e.clientY, t: this.camTarget.clone(), rot: e.button === 2 || e.button === 1, yaw0: this.yawGoal };
      moved = false;
    });
    window.addEventListener('pointerup', (e) => {
      if (!this.active || !down) return;
      if (!moved && !down.rot) { const t = this.pick(e.clientX, e.clientY); if (t) this.onTileClick?.(t); }
      down = null;
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      if (down) {
        const dx = e.clientX - down.x, dy = e.clientY - down.y;
        if (Math.abs(dx) + Math.abs(dy) > 5) moved = true;
        if (down.rot) this.yawGoal = down.yaw0 - dx * 0.008;
        else if (moved) {
          // da pixel a unità mondo nella vista isometrica (il terreno in verticale è accorciato dall'inclinazione)
          const k = (2 * this.viewH()) / innerHeight;
          this.camTarget.copy(down.t).addScaledVector(RIGHT, -dx * k).addScaledVector(DOWN, -dy * k / Math.sin(ISO_PITCH));
          this.camTarget.y = 0;
          this.follow = false;
        }
      }
      const t = this.pick(e.clientX, e.clientY);
      this.hover = t;
      this.onHover?.(t, e.clientX, e.clientY);
    });
    el.addEventListener('wheel', (e) => { if (!this.active) return; this.dist = Math.max(8, Math.min(140, this.dist * (e.deltaY > 0 ? 1.1 : 1 / 1.1))); }, { passive: true });
    window.addEventListener('keydown', (e) => {
      if (!this.active || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      const k = 1.2 * S * 0.6;
      if (e.key === 'q' || e.key === 'Q') this.yawGoal -= Math.PI / 2;
      if (e.key === 'e' || e.key === 'E') this.yawGoal += Math.PI / 2;
      const pan = { ArrowLeft: [RIGHT, -k], a: [RIGHT, -k], ArrowRight: [RIGHT, k], d: [RIGHT, k], ArrowUp: [DOWN, -k], w: [DOWN, -k], ArrowDown: [DOWN, k], s: [DOWN, k] }[e.key];
      if (pan) { this.camTarget.addScaledVector(pan[0], pan[1]); this.follow = false; }
      if (e.key === ' ' || e.key === 'c') this.follow = true;
    });
  }

  viewH() { return this.dist * 0.34; } // mezza altezza del riquadro ortografico (lo zoom)

  pick(cx, cy) {
    if (!this.tileMeshes) return null;
    const v = new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
    const hit = this.ray.intersectObjects(this.tileMeshes, false)[0];
    return hit ? hit.object.userData.tile : null;
  }

  // ------------- costruzione mappa -------------
  build(state) {
    const map = state.map;
    for (const e of this.tiles.values()) this.scene.remove(e.group);
    this.tiles.clear(); this.poiMarkers.clear();
    this.tileMeshes = [];
    this.lightSources = [];
    this.faded.clear();
    // l'Abisso è un piccolo diorama: visuale più larga per vedere tutte le porte
    if (map.abyss && !this.abyssView) this.dist = 70;
    this.abyssView = !!map.abyss;
    const act = ACTS[state.act];
    this.scene.fog = new THREE.FogExp2(act.fog, 0.024 / S);
    this.scene.background = new THREE.Color(act.fog).multiplyScalar(0.6);
    this.mist.material.color.set(act.fog).multiplyScalar(0.5);
    this.actLook = act; // i colori dell'atto tingono cielo e nebbia; la luce la decide l'ora del giorno (applyDaylight)
    // centro
    let cx = 0, cz = 0, n = 0;
    for (const t of Object.values(map.tiles)) { const p = hexPos(t.q, t.r); cx += p.x; cz += p.z; n++; }
    this.center = new THREE.Vector3(cx / n, 0, cz / n);
    this.geo = this.geo || (() => { const g = new THREE.CylinderGeometry(0.985 * S, 1.0 * S, 1, 6, 1); g.translate(0, 0.5, 0); return g; })();
    for (const t of Object.values(map.tiles)) this.buildTile(t, state);
    this.mapId = `${state.seed}:${state.act}`;
    this.mapV = map.v;
    this.follow = true;
    this.snapParty = true; // mappa nuova: gli eroi compaiono al loro posto senza attraversarla
  }

  topMat(t, corrupted, revealed) {
    const key = `${t.b}:${t.dec % 3}:${corrupted}:${revealed}`;
    this._mats ||= new Map();
    if (this._mats.has(key)) return this._mats.get(key);
    const bd = BIOMES[t.b];
    let m;
    if (!revealed) {
      // nebbia di guerra: il terreno del bioma, molto scurito e desaturato, come visto al buio
      const dark = bd.top.map((c) => mix(c, '#2a2438', 0.5));
      const tex = texFromCanvas(tileTexture(dark, (t.dec % 3) + 1, DETAIL[t.b]));
      // un filo di luce propria fredda: la sagoma si legge anche nel buio della notte
      m = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0, emissive: new THREE.Color('#2a2440'), emissiveIntensity: 0.55 });
    }
    else {
      const tex = texFromCanvas(tileTexture(bd.top, (t.dec % 3) + 1, DETAIL[t.b]));
      m = new THREE.MeshStandardMaterial({ map: tex, roughness: bd.water ? 0.35 : 1, metalness: 0 });
      if (corrupted) { m.color.set('#a08aa8'); m.emissive = new THREE.Color('#3a1a4a'); m.emissiveIntensity = 0.5; }
      if (bd.water) { m.emissive = new THREE.Color('#1a3a5a'); m.emissiveIntensity = 0.4; m.userData.water = true; }
    }
    this._mats.set(key, m);
    return m;
  }
  sideMat(t, revealed) {
    const key = `side:${t.b}:${revealed}`;
    this._mats ||= new Map();
    if (this._mats.has(key)) return this._mats.get(key);
    const bd = BIOMES[t.b];
    const tex = texFromCanvas(sideTexture(revealed ? bd.side : mix(bd.side, '#1a1424', 0.45)));
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(3, 1);
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 1 });
    this._mats.set(key, m);
    return m;
  }

  buildTile(t, state) {
    const group = new THREE.Group();
    const p = hexPos(t.q, t.r);
    group.position.copy(p);
    const mesh = new THREE.Mesh(this.geo, [this.sideMat(t, t.rev), this.topMat(t, t.cor, t.rev), this.sideMat(t, t.rev)]);
    mesh.receiveShadow = true; mesh.castShadow = true;
    mesh.userData.tile = t;
    group.add(mesh);
    this.tileMeshes.push(mesh);
    const entry = { group, mesh, t, b: t.b, decor: new THREE.Group(), poiGroup: new THREE.Group(), icon: null, rev: null, cor: null, poiState: null };
    group.add(entry.decor); group.add(entry.poiGroup);
    // decorazioni del bioma
    const bd = BIOMES[t.b];
    let s = t.dec;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    // Ogni oggetto deve stare tutto dentro il suo esagono (raggio interno ~0.87) e non toccare gli altri:
    // FOOT è il raggio di ingombro alla base con scala 1. Sulle caselle con un luogo non si mettono alberi o rocce.
    const INNER = 0.82 * S;
    const placed = [];
    const place = (kind, v, sc) => {
      sc *= DS;
      let foot = (FOOT[kind] || 0.4) * sc;
      if (foot > INNER) { sc *= INNER / foot; foot = INNER; }
      for (let tries = 0; tries < 10; tries++) {
        const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * (INNER - foot);
        const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
        if (placed.some((o) => Math.hypot(o.x - x, o.z - z) < (o.foot + foot) * 0.9)) continue;
        const m = prop(kind, v);
        m.position.set(x, 0, z);
        m.rotation.y = rnd() * Math.PI * 2;
        m.scale.setScalar(sc);
        entry.decor.add(m);
        placed.push({ x, z, foot });
        return true;
      }
      return false;
    };
    if (!t.poi && bd.decor.length) {
      if (bd.decor.includes('peak')) { place('peak', Math.floor(rnd() * 3), 1.3); for (let i = 0; i < 2; i++) place('rock', Math.floor(rnd() * 3), 0.5 + rnd() * 0.3); } // una montagna per casella, piena
      else {
        // la casella è molto più grande degli oggetti: ce ne stanno di più
        const count = Math.floor((rnd() * 3 * bd.decorRate + (bd.decorRate > 0.8 ? 1 : 0)) * 2.6);
        for (let i = 0; i < count; i++) {
          const kind = bd.decor[Math.floor(rnd() * bd.decor.length)];
          place(kind, Math.floor(rnd() * 3), 0.55 + rnd() * 0.25);
        }
      }
    }
    if (bd.decor.includes('pine') || bd.decor.includes('reed')) for (let i = 0; i < 3; i++) place('flower', Math.floor(rnd() * 3), 0.8);
    this.tiles.set(hkey(t.q, t.r), entry);
    this.scene.add(group);
    this.updateTile(entry, t, state);
  }

  buildPoi(entry, t, state) {
    const g = entry.poiGroup;
    for (const c of g.children) this.animated.delete(c);
    while (g.children.length) g.remove(g.children[0]);
    entry.icon = null;
    entry.light = null;
    this.poiMarkers.delete(entry);
    const poi = t.poi;
    if (!poi) return;
    // gli oggetti dei luoghi sono modelli 3D, con le facciate rivolte al centro del luogo;
    // le parti luminose (finestre, fiamme, cristalli) brillano da sole
    const add = (kind, v, x, z, sc = 1) => { const m = prop(kind, v); m.position.set(x * S * 1.1, 0, z * S * 1.1); m.scale.setScalar(sc * DS * 1.3); m.rotation.y = x || z ? Math.atan2(-x, -z) : Math.PI / 4; g.add(m); if (m.userData.anim) this.animated.add(m); return m; };
    // i fari svettano sopra la nebbia: anche nelle caselle inesplorate se ne vede la sagoma spenta,
    // così il gruppo sa dove dirigersi (senza segnalino né luce finché non ci si avvicina)
    if (!t.rev) { if (poi.t === 'beacon') add('beacon', 0, 0, 0, 0.75); return; }
    switch (poi.t) {
      case 'town': add('house', 0, -0.36, -0.3, 0.52); add('house', 1, 0.36, -0.32, 0.48); add('house', 2, 0.4, 0.3, 0.44); add('fire', 0, -0.36, 0.32, 0.5); entry.light = { color: '#ffb547', i: 3 }; break;
      case 'merchant': add('cart', 0, -0.1, -0.1, 0.6); add('lantern', 0, 0.42, 0.25, 0.6); entry.light = { color: '#ffd27a', i: 3 }; break;
      case 'camp': add('tent', 0, -0.25, -0.25, 0.6); add('fire', 0, 0.35, 0.3, 0.55); entry.light = { color: '#ff8a3a', i: 3, flicker: true }; break;
      case 'beacon': add(poi.lit ? 'beaconLit' : 'beacon', 0, 0, 0, 0.75); if (poi.lit) entry.light = { color: '#ffd27a', i: 5, h: 2.2, flicker: true }; break; // la luce parte dalla lanterna in cima
      case 'crystal': add('crystal', 0, 0, 0, 0.75); entry.light = { color: '#7fd4ff', i: 4 }; break;
      case 'shrine': add('shrine', 0, 0, 0, 0.7); entry.light = { color: '#fff2b0', i: 2.5 }; break;
      case 'den': add('cave', 0, 0, -0.1, 0.62); add('bones', 0, 0.42, 0.38, 0.55); break;
      case 'boss': add(state.act === 3 ? 'cathedral' : state.act === 2 ? 'castle' : 'tower', 0, 0, -0.05, state.act === 3 ? 0.62 : 0.7); entry.light = { color: state.act === 3 ? '#ff5c7a' : '#7dff9a', i: 4 }; break;
      case 'story': add('sign', 0, 0.3, 0.3, 0.6); break;
      case 'event': if (!poi.done) add('sign', 0, 0.32, 0.3, 0.55); break;
    }
    if (!poi.done || ['town', 'merchant', 'camp', 'boss'].includes(poi.t)) {
      // segnalino a spillo: la punta scende su un'asticella fino alla casella, cerchiata a terra dal suo colore
      const col = POI_COL[poi.t] || '#ffffff';
      const tip = 1.9 * DS;
      const sm = new THREE.SpriteMaterial({ map: texFromCanvas(poiPin(poi.t)), depthTest: false, transparent: true });
      const icon = new THREE.Sprite(sm);
      icon.center.set(0.5, 0);
      icon.scale.set(1.3, 1.95, 1);
      icon.position.set(0, tip, 0);
      icon.renderOrder = 10;
      g.add(icon);
      entry.icon = icon;
      const mk = { icon, tip, ph: Math.random() * 6, ring: null, stem: null };
      if (poi.done) sm.opacity = 0.5;
      else {
        this._stemGeo = this._stemGeo || (() => { const sg = new THREE.CylinderGeometry(0.06, 0.06, 1, 4); sg.translate(0, 0.5, 0); return sg; })();
        const stem = new THREE.Mesh(this._stemGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, depthWrite: false }));
        stem.scale.y = tip; stem.renderOrder = 9;
        this._poiRingGeo = this._poiRingGeo || (() => { const rg = new THREE.RingGeometry(0.74 * S, 0.92 * S, 6); rg.rotateX(-Math.PI / 2); rg.rotateY(Math.PI / 6); return rg; })();
        const ring = new THREE.Mesh(this._poiRingGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, depthWrite: false }));
        ring.position.y = 0.05; ring.renderOrder = 8;
        g.add(stem); g.add(ring);
        mk.stem = stem; mk.ring = ring;
      }
      this.poiMarkers.set(entry, mk);
    }
    if (entry.light) this.lightSources.push({ entry, ...entry.light });
  }

  // il Master può cambiare il bioma di una casella: si ricostruisce con terreno e decorazioni nuove
  rebuildTile(entry, t, state) {
    this.scene.remove(entry.group);
    this.tileMeshes = this.tileMeshes.filter((m) => m !== entry.mesh);
    this.lightSources = this.lightSources.filter((l) => l.entry !== entry);
    for (const c of entry.poiGroup.children) this.animated.delete(c);
    this.poiMarkers.delete(entry);
    this.buildTile(t, state);
  }

  updateTile(entry, t, state) {
    if (entry.b !== t.b) return this.rebuildTile(entry, t, state);
    const top = tileTop(t);
    entry.mesh.scale.y = top + 0.6 * S;
    entry.mesh.position.y = -0.6 * S;
    entry.decor.position.y = top; entry.poiGroup.position.y = top;
    entry.decor.visible = t.rev;
    const bd = BIOMES[t.b];
    if (entry.rev !== t.rev || entry.cor !== t.cor) {
      const mats = [this.sideMat(t, t.rev), this.topMat(t, t.cor, t.rev), this.sideMat(t, t.rev)];
      // se la casella è sfumata (copre un eroe) il materiale vero si rimette alla fine della sfumatura
      if (entry.mesh.userData.origMat) entry.mesh.userData.origMat = mats; else entry.mesh.material = mats;
      entry.rev = t.rev; entry.cor = t.cor;
      entry.decor.traverse((o) => { if (o.material) o.material = o.material; });
    }
    const ps = JSON.stringify([t.poi, t.rev]);
    if (entry.poiState !== ps) {
      this.lightSources = this.lightSources.filter((l) => l.entry !== entry);
      this.buildPoi(entry, t, state);
      entry.poiState = ps;
    }
    entry.t = t; entry.mesh.userData.tile = t;
    if (bd.water) entry.mesh.position.y = -0.62 * S;
  }

  // ---------- giorno e notte ----------
  // L'ora segue i turni: ogni giorno gli eroi agiscono uno dopo l'altro (travel.order), quindi il primo
  // apre all'alba, l'ultimo chiude al tramonto e il passaggio al giorno dopo attraversa la notte.
  // Nell'Abisso il tempo avanza di un quarto di giornata a ogni piano.
  syncDaylight(state) {
    let goal;
    if (state.endless && state.phase === 'abyss') goal = 1 + (state.endless.floor || 0) * 0.25 + 0.3;
    else if (state.travel?.order?.length) {
      const t = state.travel, n = t.order.length;
      const p = Math.min(1, (t.cur + (t.stage === 'roll' || t.stage === 'dawn' ? 0 : 0.5)) / n);
      goal = (state.day || 1) + 0.27 + p * 0.5;
    } else return;
    if (!this.todSet || Math.abs(goal - this.todGoal) > 3) { this.tod = goal; this.todSet = true; } // primo arrivo o salto lungo: niente giorni di corsa
    this.todGoal = goal;
  }
  applyDaylight(dt, t) {
    // l'ora scorre morbida verso quella dei turni (attraversando la notte quando cambia il giorno)
    this.tod += (this.todGoal - this.tod) * Math.min(1, dt * 0.6);
    const f = ((this.tod % 1) + 1) % 1;
    const ang = (f - 0.25) * Math.PI * 2;
    const elev = Math.sin(ang); // −1 mezzanotte, 1 mezzogiorno
    const sm = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
    const day = sm(-0.1, 0.4, elev), dusk = Math.exp(-(elev * elev) / 0.06) * sm(-0.55, -0.25, elev);
    this.dayK = day;
    const A = this.actLook || ACTS[1];
    const C = (h) => new THREE.Color(h);
    // sole o luna: il sole sorge a est e tramonta a ovest, di notte una luna fredda dall'altra parte
    const up = Math.abs(elev), R = 50;
    const az = elev >= 0 ? ang : ang + Math.PI;
    this.sun.position.set(this.target.x + Math.cos(az) * R, 12 + up * 40, this.target.z + Math.sin(az) * R * 0.6 + 14);
    this.sun.target.position.copy(this.target);
    const sunCol = C('#9fb0e8').lerp(C('#ff9a5a'), Math.min(1, dusk + day * 0.4)).lerp(C('#fff2dc'), sm(0.15, 0.6, elev));
    this.sun.color.copy(sunCol);
    this.sun.intensity = elev >= 0 ? 0.8 + 1.9 * day : 0.95; // di notte una luna chiara: la mappa resta leggibile
    this.hemi.color.copy(C('#8a9ad8').lerp(C('#f0b088'), dusk * 0.6).lerp(C(A.sky[2]).lerp(C('#dfe8ff'), 0.6), day));
    this.hemi.groundColor.copy(C('#3a3448').lerp(C('#6a5a40'), day));
    this.hemi.intensity = 1.4 + 0.45 * day;
    this.amb.color.copy(C('#3e4878').lerp(C('#6a6470'), day));
    this.amb.intensity = 0.95 - 0.15 * day;
    // nebbia e cielo: crepuscolo dell'atto di notte, foschia chiara di giorno, rosata ad alba e tramonto
    const fogCol = C(A.fog).lerp(C('#56649c'), 0.6).lerp(C('#d6906a'), dusk * 0.32).lerp(C(A.fog).lerp(C('#c8d0e0'), 0.62), day);
    if (this.scene.fog) this.scene.fog.color.copy(fogCol);
    (this.scene.background ||= new THREE.Color()).copy(fogCol).multiplyScalar(0.8);
    this.mist.material.color.copy(fogCol).multiplyScalar(0.62);
    this.engine.renderer.toneMappingExposure = 1.0 + 0.2 * day;
    this.engine.grade.uniforms.vignette.value = 0.55 - 0.2 * day;
    this.lampK = 0.35 + 0.65 * (1 - day); // lanterne e fuochi contano di più al buio
  }

  sync(state, myReach) {
    const map = state.map;
    if (!map) return;
    const id = `${state.seed}:${state.act}`;
    if (id !== this.mapId) this.build(state);
    else if (map.v !== this.mapV) {
      for (const t of Object.values(map.tiles)) { const e = this.tiles.get(hkey(t.q, t.r)); if (e) this.updateTile(e, t, state); }
      this.mapV = map.v;
    } else {
      // le POI possono cambiare senza map.v (done, lit)
      for (const t of Object.values(map.tiles)) if (t.poi) { const e = this.tiles.get(hkey(t.q, t.r)); if (e) this.updateTile(e, t, state); }
    }
    this.syncParty(state);
    this.syncDaylight(state);
    this.state = state;
    this.setReach(myReach || new Set());
  }

  // Una pedina per eroe: ognuno sta nella sua casella; l'eroe di turno ha un anello e la camera lo segue
  syncParty(state) {
    const heroes = state.heroes;
    const key = heroes.map((h) => JSON.stringify([h.id, h.cls, h.look, h.transforms, h.equip?.weapon?.base])).join('|');
    if (key !== this.partyKey) {
      for (const sp of this.partySprites) { this.scene.remove(sp); sp.dispose(); }
      this.partySprites = heroes.map((h, i) => {
        // sprite in pixel art a 8 direzioni: mostra il lato giusto anche quando si ruota la visuale
        const sp = heroSprite8(h);
        const marker = heroMarker(h);
        this.scene.add(marker);
        sp.marker = marker;
        const disp = sp.dispose;
        sp.dispose = () => { disp(); this.scene.remove(marker); marker.dispose(); };
        sp.userData = { id: h.id, phase: i * 0.7, facing: 1, heading: YAW - Math.PI / 4 };
        this.scene.add(sp);
        return sp;
      });
      this.partyKey = key;
    }
    const activeId = state.travel?.order ? state.travel.order[state.travel.cur] : null;
    // più eroi nella stessa casella si dispongono a cerchio
    const byTile = {};
    for (const h of heroes) { const pos = h.pos || state.party; (byTile[hkey(pos.q, pos.r)] ||= []).push(h.id); }
    const OFF = [[0, 0], [-0.58, 0.32], [0.54, 0.4], [0.09, -0.5]];
    for (const sp of this.partySprites) {
      const h = heroes.find((x) => x.id === sp.userData.id);
      const pos = h.pos || state.party;
      const k = hkey(pos.q, pos.r), tile = state.map.tiles[k];
      const group = byTile[k];
      const [ox, oz] = group.length > 1 ? OFF[group.indexOf(h.id)] || [0, 0] : [0, 0];
      const p = hexPos(pos.q, pos.r);
      p.x += ox; p.z += oz; p.y = tileTop(tile);
      const u = sp.userData;
      if (!u.cur || this.snapParty) { u.cur = p.clone(); u.queue = []; u.from = null; u.tileK = k; }
      else if (k !== u.tileK) {
        // cammina casella per casella lungo il percorso, passando dal centro di ognuna
        const steps = walkPath(state.map, u.tileK, k);
        if (!steps) { u.cur.copy(p); u.queue = []; u.from = null; } // spostamento lontano (rinascita, nuovo atto): appare lì
        else {
          for (const sk of steps.slice(0, -1)) { const st = state.map.tiles[sk]; const c = hexPos(st.q, st.r); c.y = tileTop(st); u.queue.push(c); }
          u.queue.push(p.clone());
        }
        u.tileK = k;
      } else if (!u.goal || u.goal.distanceTo(p) > 0.01) {
        // stessa casella, posto diverso (un compagno è arrivato o se n'è andato): pochi passi di lato
        if (u.queue.length) u.queue[u.queue.length - 1] = p.clone(); else u.queue.push(p.clone());
      }
      u.goal = p;
      sp.userData.alive = h.alive;
      sp.userData.active = h.id === activeId;
      sp.userData.slot = group.length > 1 ? group.indexOf(h.id) - (group.length - 1) / 2 : 0; // segnalini affiancati
    }
    this.snapParty = false;
    const act = this.partySprites.find((sp) => sp.userData.active) || this.partySprites.find((sp) => sp.userData.alive);
    const focus = act ? act.userData.goal : hexPos(state.party.q, state.party.r);
    if (!this.partyPos) { this.partyPos = focus.clone(); this.camTarget.copy(focus); this.target.copy(focus); }
    if (this.focusId !== act?.userData.id) { this.focusId = act?.userData.id; this.follow = true; }
    this.partyGoal = focus;
    if (this.follow !== false) this.follow = true;
  }

  setReach(set) {
    this.reach = set;
    let i = 0;
    const m = new THREE.Matrix4();
    for (const k of set) {
      const e = this.tiles.get(k);
      if (!e || i >= 200) continue;
      const p = hexPos(e.t.q, e.t.r);
      m.makeTranslation(p.x, tileTop(e.t) + 0.02, p.z);
      this.reachMesh.setMatrixAt(i++, m);
    }
    this.reachMesh.count = i;
    this.reachMesh.instanceMatrix.needsUpdate = true;
  }
  setPath(path) {
    const m = new THREE.Matrix4();
    let i = 0;
    for (const s of (path || []).slice(0, 12)) {
      const e = this.tiles.get(hkey(s.q, s.r));
      if (!e) continue;
      const p = hexPos(s.q, s.r);
      m.makeTranslation(p.x, tileTop(e.t) + 0.15, p.z);
      this.pathMesh.setMatrixAt(i++, m);
    }
    this.pathMesh.count = i;
    this.pathMesh.instanceMatrix.needsUpdate = true;
  }
  centerOnParty() { this.follow = true; }

  // Alberi, case, rocce e rilievi tra la camera e gli eroi diventano semitrasparenti
  updateOcclusion(dt) {
    if (!this.partySprites.length) return;
    const cam = this.camera.position;
    const toCam = new THREE.Vector3(Math.sin(YAW), 0, Math.cos(YAW)); // verso la camera, sul terreno
    const meshes = [];
    const owner = new Map(); // mesh colpita -> oggetto da sfumare (il modello intero o la casella)
    // solo le caselle tra un eroe e la camera, entro poche caselle
    const near = (gp) => this.partySprites.some((sp) => {
      const dx = gp.x - sp.position.x, dz = gp.z - sp.position.z;
      const along = dx * toCam.x + dz * toCam.z, side = Math.abs(dx * RIGHT.x + dz * RIGHT.z);
      return side < 2.5 * S && along > -1.2 * S && along < 5 * S;
    });
    for (const e of this.tiles.values()) {
      if (!near(e.group.position)) continue;
      for (const g of [...e.decor.children, ...e.poiGroup.children]) {
        if (g.isSprite) continue;
        g.traverse((o) => { if (o.isMesh) { meshes.push(o); owner.set(o, g); } });
      }
      meshes.push(e.mesh); owner.set(e.mesh, e.mesh);
    }
    const hits = new Set();
    const p = new THREE.Vector3(), dir = new THREE.Vector3(), foot = new THREE.Vector3();
    for (const sp of this.partySprites) {
      const h = sp.rig?.h || 1.2;
      foot.set(sp.position.x, 0, sp.position.z);
      for (const fy of [0.12, 0.5, 0.92]) {
        p.copy(sp.position); p.y += h * fy;
        dir.subVectors(p, cam);
        const len = dir.length();
        this.occRay.set(cam, dir.normalize());
        this.occRay.far = len - 0.4;
        for (const hit of this.occRay.intersectObjects(meshes, false)) {
          const o = owner.get(hit.object);
          // la casella su cui sta l'eroe non conta
          const tl = o.userData.tile;
          if (tl && hexPos(tl.q, tl.r).distanceTo(foot) < S) continue;
          hits.add(o);
        }
      }
    }
    const clone = (m) => { const c = m.clone(); c.transparent = true; c.depthWrite = false; return c; };
    for (const o of hits) {
      if (this.faded.has(o)) continue;
      const parts = [];
      o.traverse((m) => {
        if (!m.isMesh || m.userData.origMat) return;
        m.userData.origMat = m.material;
        m.material = Array.isArray(m.material) ? m.material.map(clone) : clone(m.material);
        parts.push(m);
      });
      o.userData.fadeParts = parts;
      o.userData.fadeV = 1;
      this.faded.add(o);
    }
    for (const o of this.faded) {
      const goal = hits.has(o) ? (o.userData.tile ? 0.45 : 0.32) : 1;
      o.userData.fadeV += (goal - o.userData.fadeV) * Math.min(1, dt * 8);
      const done = !o.parent || (goal === 1 && o.userData.fadeV > 0.97);
      for (const m of o.userData.fadeParts) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        if (done) { for (const x of mats) x.dispose(); m.material = m.userData.origMat; delete m.userData.origMat; }
        else for (const x of mats) x.opacity = o.userData.fadeV;
      }
      if (done) { delete o.userData.fadeParts; this.faded.delete(o); }
    }
  }
  focusTile(q, r) { const p = hexPos(q, r); this.camTarget.set(p.x, 0, p.z); this.follow = false; }

  // Passo dell'eroe lungo la coda di tappe: velocità costante con partenza e arrivo dolci,
  // un saltello al bordo della casella quando cambia la quota, polvere all'atterraggio. Ritorna true se cammina.
  walk(sp, u, dt) {
    const q = u.queue;
    if (!q?.length) { u.walked = 0; return false; }
    if (!u.from) {
      u.from = u.cur.clone(); u.segT = 0;
      u.segLen = Math.max(0.01, Math.hypot(q[0].x - u.from.x, q[0].z - u.from.z));
      u.walked ||= 0;
    }
    const next = q[0];
    // strada che resta da fare (sul terreno), per rallentare in arrivo
    let rest = u.segLen * (1 - u.segT);
    for (let i = 1; i < q.length; i++) rest += Math.hypot(q[i].x - q[i - 1].x, q[i].z - q[i - 1].z);
    const ramp = 0.45 * S;
    const ease = Math.min(1, 0.3 + Math.min(u.walked, rest) / ramp);
    const speed = WALK_SPEED * (1 + Math.min(0.6, (q.length - 1) * 0.12)) * ease; // percorsi lunghi un po' più svelti
    const step = speed * dt;
    u.walked += step;
    u.segT = Math.min(1, u.segT + step / u.segLen);
    const k = u.segT, f = u.from;
    // verso sullo schermo: lo sprite è disegnato rivolto a sinistra, verso destra si specchia
    const dir = (next.x - f.x) * RIGHT.x + (next.z - f.z) * RIGHT.z;
    if (Math.abs(dir) > 0.05) u.facing = dir > 0 ? -1 : 1;
    if (Math.hypot(next.x - f.x, next.z - f.z) > 0.05) u.heading = Math.atan2(next.x - f.x, next.z - f.z); // direzione di marcia sul terreno
    u.cur.x = f.x + (next.x - f.x) * k;
    u.cur.z = f.z + (next.z - f.z) * k;
    const dy = next.y - f.y;
    if (Math.abs(dy) < 0.05) u.cur.y = f.y + dy * k;
    else {
      // salita o discesa tra due caselle: un saltello a metà strada, più alto se si sale
      const w = Math.min(1, Math.max(0, (k - 0.4) / 0.2));
      const sm = w * w * (3 - 2 * w);
      u.cur.y = f.y + dy * sm + Math.sin(w * Math.PI) * (0.35 + Math.max(0, dy) * 0.35);
      if (w >= 1 && !u.landed) { u.landed = true; u.squash = 1; this.puff(u.cur); }
    }
    if (u.segT >= 1) {
      u.cur.copy(next); q.shift(); u.from = null; u.landed = false;
      if (!q.length) { u.walked = 0; u.squash = Math.max(u.squash || 0, 0.5); }
    }
    return true;
  }

  // sbuffo di polvere a terra (sprite che si allargano e svaniscono)
  puff(pos) {
    this._puffTex ||= texFromCanvas(glowTexture('#d8c8a8'));
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._puffTex, color: '#cbb894', transparent: true, opacity: 0.55, depthWrite: false }));
      const a = (i / 5) * Math.PI * 2 + Math.random() * 0.6;
      m.position.set(pos.x + Math.cos(a) * 0.15, pos.y + 0.08, pos.z + Math.sin(a) * 0.15);
      m.scale.setScalar(0.35);
      m.userData = { vx: Math.cos(a) * 0.9, vz: Math.sin(a) * 0.9, life: 0 };
      this.scene.add(m);
      (this.puffs ||= []).push(m);
    }
  }
  updatePuffs(dt) {
    if (!this.puffs?.length) return;
    for (const m of this.puffs) {
      const d = m.userData;
      d.life += dt;
      m.position.x += d.vx * dt; m.position.z += d.vz * dt; m.position.y += dt * 0.3;
      d.vx *= 0.92; d.vz *= 0.92;
      m.scale.setScalar(0.35 + d.life * 1.4);
      m.material.opacity = Math.max(0, 0.55 * (1 - d.life / 0.6));
    }
    for (const m of this.puffs.filter((x) => x.userData.life >= 0.6)) { this.scene.remove(m); m.material.dispose(); }
    this.puffs = this.puffs.filter((x) => x.userData.life < 0.6);
  }

  update(dt, t) {
    // rotazione morbida verso l'angolo scelto; durante la rotazione gli sprite si riorientano verso la camera
    const dy = this.yawGoal - this.yaw;
    if (Math.abs(dy) > 1e-4) {
      this.yaw = Math.abs(dy) < 0.002 ? this.yawGoal : this.yaw + dy * Math.min(1, dt * 8);
      setYaw(this.yaw);
      this.rotating = true;
    } else if (this.rotating) { this.rotating = false; this.onRotate?.(); }
    for (const o of this.animated) animateProp(o, t);
    // i segnalini dei luoghi ondeggiano piano e l'anello a terra respira
    for (const mk of this.poiMarkers.values()) {
      const b = Math.sin(t * 2.2 + mk.ph);
      mk.icon.position.y = mk.tip + 0.22 + b * 0.22;
      if (mk.stem) mk.stem.scale.y = mk.tip + 0.22 + b * 0.22;
      if (mk.ring) { mk.ring.material.opacity = 0.42 + 0.28 * (0.5 + 0.5 * Math.sin(t * 3 + mk.ph)); mk.ring.scale.setScalar(0.97 + 0.03 * Math.sin(t * 3 + mk.ph)); }
    }
    this.updatePuffs(dt);
    // party
    if (this.partyGoal && this.partyPos) {
      for (const sp of this.partySprites) {
        const u = sp.userData;
        const moving = this.walk(sp, u, dt);
        sp.position.copy(u.cur);
        sp.rotation.y = YAW;
        // direzione rispetto alla camera → una delle 8 viste; fotogramma dell'animazione
        const rel = ((YAW - (u.heading ?? YAW)) / (Math.PI / 4)) % 8;
        const dirI = ((Math.round(rel) % 8) + 8) % 8;
        const col = !u.alive ? 6 : moving ? 2 + (Math.floor(t * 8 + u.phase) % 4) : Math.floor(t * 1.8 + u.phase) % 2;
        sp.setFrame(dirI, col);
        // atterrando dopo un salto di quota il corpo si schiaccia un attimo e torna su
        u.squash = Math.max(0, (u.squash || 0) - dt * 5);
        const big = u.active ? 1.06 : 1, sq = Math.sin(u.squash * Math.PI) * u.squash;
        sp.mesh.scale.set(big * (1 + sq * 0.18), big * (1 - sq * 0.22), 1);
        if (u.active) {
          this.activeRing.visible = true;
          this.activeRing.position.set(u.cur.x, u.cur.y + 0.04, u.cur.z);
          this.activeRing.scale.setScalar(1 + Math.sin(t * 4) * 0.06);
          this.partyPos.copy(u.cur);
        }
      }
      // segnalini: altezza fissa sullo schermo (~5% della finestra), più discreti quando lo zoom è ravvicinato
      const vh = this.viewH();
      const fade = Math.max(0.35, Math.min(1, (this.dist - 10) / 30));
      for (const sp of this.partySprites) {
        const u = sp.userData, m = sp.marker;
        if (!m) continue;
        m.setStyle(!u.alive ? 'ko' : u.active ? 'act' : 'base');
        const base = vh * 0.1, hgt = base * (u.active ? 1.2 : 1);
        m.scale.set(hgt * MARK_W / MARK_H, hgt, 1);
        const bob = u.active ? Math.sin(t * 3) * hgt * 0.08 : 0;
        // più eroi nella stessa casella: i segnalini si affiancano sullo schermo invece di sovrapporsi
        const off = (u.slot || 0) * base * (MARK_W / MARK_H) * 1.1;
        m.position.set(u.cur.x + RIGHT.x * off, u.cur.y + (sp.rig?.h || 1.2) + 0.2 + Math.abs(bob), u.cur.z + RIGHT.z * off);
        m.material.opacity = u.active ? Math.max(fade, 0.6) : fade;
      }
      if (!this.partySprites.some((sp) => sp.userData.active)) { this.activeRing.visible = false; this.partyPos.lerp(this.partyGoal, Math.min(1, dt * 2.2)); }
      if (this.follow) {
        this._ft ||= new THREE.Vector3();
        // nell'Abisso la camera inquadra tutto il piccolo diorama, porte comprese
        this._ft.copy(this.abyssView && this.center ? this.center : this.partyPos);
        // il gruppo sta un po' sopra il centro: in basso ci sono il pannello del turno e le schede degli eroi
        if (!this.abyssView) this._ft.addScaledVector(DOWN, this.viewH() * 0.16);
        this.camTarget.lerp(this._ft, Math.min(1, dt * 3));
      }
    }
    // camera
    this.target.lerp(this.camTarget, Math.min(1, dt * 6));
    const vh = this.viewH(), asp = innerWidth / innerHeight;
    if (this.camera.top !== vh || this.camera.right !== vh * asp) {
      Object.assign(this.camera, { left: -vh * asp, right: vh * asp, top: vh, bottom: -vh });
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.set(
      this.target.x + Math.sin(YAW) * Math.cos(ISO_PITCH) * CAM_DIST,
      this.target.y + 0.4 + Math.sin(ISO_PITCH) * CAM_DIST,
      this.target.z + Math.cos(YAW) * Math.cos(ISO_PITCH) * CAM_DIST);
    this.camera.lookAt(this.target.x, this.target.y + 0.4, this.target.z);
    // sole che segue la camera (ombre stabili)
    this.applyDaylight(dt, t);
    // l'area delle ombre segue lo zoom
    const shc = this.sun.shadow.camera, ext = Math.max(30, vh * asp * 1.25);
    if (shc.right !== ext) { Object.assign(shc, { left: -ext, right: ext, top: ext, bottom: -ext }); shc.updateProjectionMatrix(); }
    this.updateOcclusion(dt);
    // icone che fluttuano, hover
    for (const e of this.tiles.values()) if (e.icon) e.icon.position.y = 2.1 * DS + Math.sin(t * 2 + e.t.q) * 0.2;
    if (this.hover && this.active) {
      const p = hexPos(this.hover.q, this.hover.r);
      this.hoverRing.position.set(p.x, tileTop(this.hover) + 0.03, p.z);
      this.hoverRing.visible = true;
      this.hoverRing.material.opacity = 0.6 + Math.sin(t * 6) * 0.3;
    } else this.hoverRing.visible = false;
    // luci: assegna il pool alle sorgenti più vicine
    const srcs = this.lightSources.map((s) => ({ s, d: s.entry.group.position.distanceToSquared(this.target) })).sort((a, b) => a.d - b.d).slice(0, this.lights.length);
    this.lights.forEach((l, i) => {
      const it = srcs[i];
      if (!it) { l.intensity = 0; return; }
      const gp = it.s.entry.group.position;
      l.position.set(gp.x, it.s.entry.poiGroup.position.y + (it.s.h ?? 1.0) * DS, gp.z + 0.3 * S);
      l.color.set(it.s.color);
      l.intensity = (this.lampK ?? 1) * it.s.i * 9 * (it.s.flicker ? 0.85 + Math.sin(t * 13 + i) * 0.1 + Math.sin(t * 7.3) * 0.08 : 1);
    });
    // cenere
    const ap = this.ash.geometry.attributes.position;
    const threat = this.state?.threat || 0;
    this.ash.material.opacity = 0.35 + threat / 160;
    for (let i = 0; i < ap.count; i++) {
      let y = ap.getY(i) - dt * (0.4 + (i % 5) * 0.1) * 2.6;
      let x = ap.getX(i) + Math.sin(t + i) * dt * 0.2;
      if (y < -0.5) { y = (10 + Math.random() * 2) * (S * 0.6); x = (Math.random() - 0.5) * 40 * (S * 0.6); ap.setZ(i, (Math.random() - 0.5) * 30 * (S * 0.6)); }
      ap.setY(i, y); ap.setX(i, x);
    }
    ap.needsUpdate = true;
    this.ash.position.set(this.target.x, 0, this.target.z);
    // lucciole
    const fp = this.flies.geometry.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const ph = this.flyPhase[i];
      fp.setX(i, fp.getX(i) + Math.sin(t * 0.7 + ph) * dt * 0.4);
      fp.setY(i, 0.8 + Math.sin(t * 1.3 + ph) * 0.6 + 0.6);
      fp.setZ(i, fp.getZ(i) + Math.cos(t * 0.6 + ph) * dt * 0.4);
    }
    fp.needsUpdate = true;
    this.flies.position.set(this.target.x, 0, this.target.z);
    this.flies.material.opacity = (0.5 + Math.sin(t * 3) * 0.3) * (1 - (this.dayK ?? 0) * 0.9); // le lucciole si vedono di notte
  }
}

// Percorso a piedi tra due caselle (chiavi hkey) per l'animazione: lista di chiavi dalla prima tappa all'arrivo.
// null se troppo lontano o irraggiungibile (allora l'eroe compare direttamente all'arrivo).
function walkPath(map, fromK, toK, max = 14) {
  if (!map.tiles[fromK] || !map.tiles[toK]) return null;
  const prev = { [fromK]: null }, dist = { [fromK]: 0 };
  const q = [fromK];
  while (q.length) {
    const k = q.shift();
    if (k === toK) break;
    if (dist[k] >= max) continue;
    const t = map.tiles[k];
    for (const n of neighbors(t.q, t.r)) {
      const nk = hkey(n.q, n.r), tl = map.tiles[nk];
      if (!tl || nk in prev || (BIOMES[tl.b].blocked && nk !== toK)) continue;
      prev[nk] = k; dist[nk] = dist[k] + 1; q.push(nk);
    }
  }
  if (!(toK in prev)) return null;
  const out = [];
  for (let k = toK; k !== fromK; k = prev[k]) out.unshift(k);
  return out;
}

// BFS lato client per mostrare le caselle raggiungibili
export function reachable(state) {
  const out = new Set();
  const map = state.map, t = state.travel;
  if (!map || state.phase !== 'map' || t.stage !== 'move' || t.steps <= 0) return out;
  const start = hkey(state.party.q, state.party.r);
  const dist = { [start]: 0 };
  const q = [[state.party.q, state.party.r]];
  while (q.length) {
    const [cq, cr] = q.shift();
    const d = dist[hkey(cq, cr)];
    if (d >= t.steps) continue;
    for (const n of neighbors(cq, cr)) {
      const k = hkey(n.q, n.r), tl = map.tiles[k];
      if (!tl || k in dist || !tl.rev || BIOMES[tl.b].blocked) continue;
      dist[k] = d + 1; out.add(k); q.push([n.q, n.r]);
    }
  }
  return out;
}
export function pathTo(state, goal) {
  const map = state.map, t = state.travel;
  const start = hkey(state.party.q, state.party.r), gk = hkey(goal.q, goal.r);
  const prev = { [start]: null };
  const q = [[state.party.q, state.party.r, 0]];
  while (q.length) {
    const [cq, cr, d] = q.shift();
    if (hkey(cq, cr) === gk) break;
    if (d >= t.steps) continue;
    for (const n of neighbors(cq, cr)) {
      const k = hkey(n.q, n.r), tl = map.tiles[k];
      if (!tl || k in prev || !tl.rev || BIOMES[tl.b].blocked) continue;
      prev[k] = hkey(cq, cr); q.push([n.q, n.r, d + 1]);
    }
  }
  if (!(gk in prev)) return null;
  const path = []; let k = gk;
  while (k && k !== start) { const [qq, rr] = k.split(',').map(Number); path.unshift({ q: qq, r: rr }); k = prev[k]; }
  return path;
}
