// Dadi: d20 3D per le prove narrative, d6 in CSS 3D per la Riserva del Cammino
import * as THREE from 'three';
import { STAT_NAMES } from '/shared/rules.js';

let r3 = null;
function d20Renderer() {
  if (r3) return r3;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 260;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setSize(260, 260, false);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
  cam.position.set(0, 0, 6);
  scene.add(new THREE.AmbientLight('#8a7ab8', 1.4));
  const key = new THREE.DirectionalLight('#ffd8a0', 2.6); key.position.set(2, 3, 4); scene.add(key);
  const rim = new THREE.PointLight('#ff7a2f', 6, 10); rim.position.set(-2, -1, 2); scene.add(rim);
  // icosaedro con un numero stampato su ogni faccia (atlante 5x4); le facce opposte sommano 21 come nei d20 veri
  const geo = new THREE.IcosahedronGeometry(1.5, 0); // non indicizzata: 20 facce x 3 vertici
  const pos = geo.attributes.position;
  const faces = [];
  for (let f = 0; f < 20; f++) {
    const a = new THREE.Vector3().fromBufferAttribute(pos, f * 3);
    const b = new THREE.Vector3().fromBufferAttribute(pos, f * 3 + 1);
    const c = new THREE.Vector3().fromBufferAttribute(pos, f * 3 + 2);
    const g = a.clone().add(b).add(c).divideScalar(3);
    faces.push({ a, g, n: g.clone().normalize(), num: 0 });
  }
  let next = 1;
  for (const f of faces) {
    if (f.num) continue;
    const opp = faces.find((o) => !o.num && o !== f && o.n.dot(f.n) < -0.99);
    f.num = next;
    if (opp) opp.num = 21 - next;
    next++;
  }
  const W = 640, H = 512, C = 128;
  const atlas = document.createElement('canvas'); atlas.width = W; atlas.height = H;
  const ax = atlas.getContext('2d');
  ax.fillStyle = '#c9a24a'; ax.fillRect(0, 0, W, H);
  ax.textAlign = 'center'; ax.textBaseline = 'middle';
  const uv = new Float32Array(20 * 6);
  faces.forEach((f, i) => {
    const x0 = ((f.num - 1) % 5) * C, y0 = Math.floor((f.num - 1) / 5) * C;
    // il numero sta nel baricentro del triangolo (a 2/3 dell'altezza dal vertice in alto)
    const tx = x0 + C / 2, ty = y0 + C * 0.64;
    ax.font = `900 ${f.num >= 10 ? 40 : 48}px Georgia, serif`;
    ax.lineWidth = 6; ax.strokeStyle = '#2a1606'; ax.fillStyle = '#fff4cc';
    ax.strokeText(String(f.num), tx, ty);
    ax.fillText(String(f.num), tx, ty);
    if (f.num === 6 || f.num === 9) ax.fillRect(tx - 12, ty + 22, 24, 4); // trattino che distingue 6 da 9
    // vertice a in alto, b in basso a sinistra, c in basso a destra (ordine antiorario visto da fuori)
    const u0 = x0 / W, u1 = (x0 + C) / W, vTop = 1 - y0 / H, vBot = 1 - (y0 + C) / H, e = 0.003;
    uv.set([(u0 + u1) / 2, vTop - e, u0 + e, vBot + e, u1 - e, vBot + e], i * 6);
  });
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const tex = new THREE.CanvasTexture(atlas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.45, roughness: 0.4, flatShading: true, emissive: '#3a2008', emissiveIntensity: 0.5 });
  const die = new THREE.Mesh(geo, mat);
  die.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: '#fff2b0' })));
  scene.add(die);
  // per ogni numero: la rotazione che porta la sua faccia verso la camera, con il numero dritto
  const rest = {};
  for (const f of faces) {
    const up = f.a.clone().sub(f.g).normalize();
    const right = new THREE.Vector3().crossVectors(up, f.n);
    const m = new THREE.Matrix4().makeBasis(right, up, f.n).transpose();
    rest[f.num] = new THREE.Quaternion().setFromRotationMatrix(m);
  }
  r3 = { canvas, renderer, scene, cam, die, mat, rest };
  return r3;
}

// Mostra un tiro d20 animato. roll: {nat, bonus, total, dc, success, stat, name}
// Il dado rotola rallentando e si ferma esattamente sulla faccia del risultato: nessun numero finto durante il tiro.
export function showD20(container, roll, onDone) {
  const R = d20Renderer();
  container.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'd20wrap';
  wrap.appendChild(R.canvas);
  const info = document.createElement('div');
  info.className = 'd20info';
  info.innerHTML = `<div class="d20who">${roll.name} — prova di ${STAT_NAMES[roll.stat]}</div><div class="d20dc">CD ${roll.dc}</div>`;
  container.appendChild(wrap);
  container.appendChild(info);
  container.classList.add('show');
  const dur = 1700;
  const t0 = performance.now();
  const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
  const spin = Math.PI * (6 + Math.random() * 2); // angolo totale prima di fermarsi
  const goal = R.rest[roll.nat] || R.rest[1];
  const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (Math.random() - 0.5) * 0.35);
  const spinQ = new THREE.Quaternion();
  R.mat.color.set('#ffffff');
  const tick = (now) => {
    const k = Math.min(1, (now - t0) / dur);
    const ease = 1 - Math.pow(1 - k, 3);
    spinQ.setFromAxisAngle(axis, spin * (1 - ease));
    R.die.quaternion.copy(spinQ).multiply(tilt).multiply(goal);
    R.die.position.y = Math.abs(Math.sin(k * Math.PI * 3)) * Math.pow(1 - k, 1.5) * 0.7;
    R.renderer.render(R.scene, R.cam);
    if (k < 1) { requestAnimationFrame(tick); return; }
    wrap.classList.add('landed');
    if (roll.nat === 20) wrap.classList.add('nat20');
    if (roll.nat === 1) wrap.classList.add('nat1');
    R.mat.color.set(roll.success ? '#fff0c0' : '#c07070');
    R.renderer.render(R.scene, R.cam);
    const res = document.createElement('div');
    res.className = 'd20res ' + (roll.success ? 'ok' : 'ko');
    res.innerHTML = `<span class="calc">${roll.nat} ${roll.bonus >= 0 ? '+' : '−'} ${Math.abs(roll.bonus)} = <b>${roll.total}</b></span><span class="verdict">${roll.nat === 20 ? 'CRITICO! ' : roll.nat === 1 ? 'DISASTRO! ' : ''}${roll.success ? 'SUCCESSO' : 'FALLIMENTO'}</span>`;
    info.appendChild(res);
    onDone?.();
  };
  requestAnimationFrame(tick);
}

// Dado a 6 facce in CSS 3D: rotazione finale per ogni valore (gradi attorno a X e Y)
// Il rotolamento parte da più giri completi della stessa rotazione, così l'unico arresto è sulla faccia giusta.
const FACE_ROT = { 1: [0, 0], 2: [-90, 0], 3: [0, 90], 4: [0, -90], 5: [90, 0], 6: [0, 180] };
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
// elapsed: ms già trascorsi del rotolamento, così un ridisegno a metà lo prosegue invece di ricominciarlo
export function d6Html(value, rolling, cls = '', elapsed = 0) {
  const face = (n, pos) => `<div class="face f${pos}">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `<span class="${PIPS[n].includes(i) ? 'pip' : ''}"></span>`).join('')}</div>`;
  const [fx, fy] = FACE_ROT[value] || FACE_ROT[1];
  return `<div class="d6 ${cls}"><div class="cube ${rolling ? 'rolling' : ''}" style="--fx:${fx}deg;--fy:${fy}deg${rolling && elapsed ? `;animation-delay:-${Math.round(elapsed)}ms` : ''}">${face(1, 1)}${face(2, 2)}${face(3, 3)}${face(4, 4)}${face(5, 5)}${face(6, 6)}</div></div>`;
}
