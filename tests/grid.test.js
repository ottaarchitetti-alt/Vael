// Griglia di battaglia: 2 file × 3 corsie per lato, mai due unità nella stessa casella
import test from 'node:test';
import assert from 'node:assert';
import { Game } from '../server/game.js';
import { RNG } from '../server/rng.js';
import { startCombat, arrangeGrid, summonMinions } from '../server/combat.js';

function makeGame(seed) {
  const g = new Game(() => {});
  g.fixedSeed = seed; g.rng = new RNG(seed);
  g.timer = () => {};
  return g;
}
// celle occupate: eroi tutti (anche a terra restano visibili), nemici solo vivi
function assertGrid(c, label) {
  for (const side of ['hero', 'enemy']) {
    const us = c.units.filter((u) => u.side === side && (side === 'hero' || u.alive));
    const cells = us.map((u) => `${u.row}:${u.lane}`);
    for (const u of us) {
      assert.ok(u.row === 0 || u.row === 1, `${label}: fila valida per ${u.name}`);
      assert.ok(u.lane >= 0 && u.lane <= 2, `${label}: corsia valida per ${u.name}`);
    }
    assert.equal(new Set(cells).size, cells.length, `${label}: casella doppia tra ${side} (${cells.join(' ')})`);
    for (const r of [0, 1]) assert.ok(us.filter((u) => u.row === r).length <= 3, `${label}: più di 3 ${side} nella fila ${r}`);
  }
}
function battle(seed, classes, enemies) {
  const g = makeGame(seed);
  const p = g.addPlayer({ name: 'T', token: 'grid' + seed, isHost: true });
  for (const cls of classes) g.handle(p, { type: 'create_hero', name: cls, cls });
  g.handle(p, { type: 'start' });
  g.s.event = null; g.s.vote = null; g.s.phase = 'map';
  startCombat(g, enemies);
  return { g, p, c: g.s.combat };
}

test('arrangeGrid: al massimo 3 per fila, chi avanza passa all\'altra fila', () => {
  const units = Array.from({ length: 5 }, (_, i) => ({ name: 'u' + i, row: 0 }));
  arrangeGrid(units);
  assert.equal(units.filter((u) => u.row === 0).length, 3);
  assert.equal(units.filter((u) => u.row === 1).length, 2);
  assert.equal(new Set(units.map((u) => `${u.row}:${u.lane}`)).size, 5);
});

test('inizio battaglia: 4 eroi di prima fila e 5 nemici di prima fila trovano tutti una casella', () => {
  const { c } = battle(7, ['lama', 'ombra', 'lama', 'ombra'], ['lupo_bruma', 'bandito_sale', 'melma_cenere', 'cenerario', 'lupo_bruma']);
  assertGrid(c, 'inizio');
});

test('Avanza/Arretra con la fila piena scambia il posto invece di sovrapporsi', () => {
  const { g, p, c } = battle(11, ['lama', 'ombra', 'lama', 'arcanista'], ['lupo_bruma', 'lupo_bruma']);
  assertGrid(c, 'prima');
  const heroes = c.units.filter((u) => u.side === 'hero');
  for (let i = 0; i < 12; i++) {
    const u = heroes[i % heroes.length];
    c.active = u.id; u.acted = false;
    g.handle(p, { type: 'combat', kind: 'move' });
    assertGrid(c, 'dopo lo spostamento ' + i);
    assert.equal(g.s.heroes.find((h) => h.id === u.heroId).row, u.row, 'la fila dell\'eroe resta allineata alla sua unità');
  }
});

test('evocazioni del boss: i rinforzi non finiscono mai su una casella occupata', () => {
  const { g, c } = battle(5, ['lama', 'custode', 'arcanista', 'cacciatrice'], ['lampionaio', 'cenerario', 'falena_lamentosa']);
  assertGrid(c, 'inizio boss');
  const boss = c.units.find((u) => u.boss);
  for (let i = 0; i < 4; i++) {
    summonMinions(g, boss, []);
    assertGrid(c, 'dopo l’evocazione ' + i);
    // un rinforzo cade: la sua casella torna libera per il prossimo
    const minion = c.units.filter((u) => u.side === 'enemy' && !u.boss && u.alive).pop();
    if (i % 2) { minion.alive = false; minion.hp = 0; }
  }
  assert.ok(c.units.filter((u) => u.side === 'enemy' && u.alive).length <= 5, 'mai più di 5 nemici vivi');
});
