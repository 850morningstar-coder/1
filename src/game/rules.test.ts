import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDamageToHull,
  circleIntersects,
  clampDt,
  clampPlayerPosition,
  computeKillScore,
  cycleWeapon,
  formatScore,
  formatTimeClock,
  getBodyDataState,
  getEnemyStats,
  getWaveConfig,
  getWeaponProjectiles,
  normalizeVector,
  pickArchetype,
  shouldTriggerWaveAdvance,
} from './rules';

test('clampDt caps frame delta at 0.05s and handles invalid values', () => {
  assert.equal(clampDt(0.016), 0.016);
  assert.equal(clampDt(0.4), 0.05);
  assert.equal(clampDt(-1), 0);
  assert.equal(clampDt(Number.NaN), 0);
});

test('normalizeVector normalizes diagonals and preserves zero vectors', () => {
  const diag = normalizeVector(1, 1);
  assert.ok(Math.abs(diag.x - Math.SQRT1_2) < 1e-6);
  assert.ok(Math.abs(diag.y - Math.SQRT1_2) < 1e-6);
  const zero = normalizeVector(0, 0);
  assert.equal(zero.x, 0);
  assert.equal(zero.y, 0);
  assert.equal(zero.mag, 0);
});

test('clampPlayerPosition keeps player inside arena bounds with HUD padding', () => {
  const clampedLow = clampPlayerPosition(-100, -50, 13, 640, 480);
  assert.equal(clampedLow.x, 25);
  assert.equal(clampedLow.y, 37);

  const clampedHigh = clampPlayerPosition(900, 800, 13, 640, 480);
  assert.equal(clampedHigh.x, 615);
  assert.equal(clampedHigh.y, 451);
});

test('circleIntersects accurately detects overlap and separation', () => {
  assert.equal(circleIntersects(0, 0, 10, 15, 0, 5), true);
  assert.equal(circleIntersects(0, 0, 10, 16, 0, 5), false);
  assert.equal(circleIntersects(10, 10, 8, 10, 10, 2), true);
});

test('weapon cycling and projectile patterns match roles', () => {
  assert.equal(cycleWeapon('twin'), 'spread');
  assert.equal(cycleWeapon('spread'), 'lance');
  assert.equal(cycleWeapon('lance'), 'twin');

  assert.equal(getWeaponProjectiles('twin').length, 2);
  assert.equal(getWeaponProjectiles('spread').length, 5);
  const lance = getWeaponProjectiles('lance');
  assert.equal(lance.length, 1);
  assert.equal(lance[0].piercing, true);
  assert.ok(lance[0].damage > getWeaponProjectiles('twin')[0].damage);
});

test('computeKillScore scales with combo and caps multiplier safely', () => {
  const first = computeKillScore(100, 0);
  assert.equal(first.points, 100);
  assert.equal(first.nextCombo, 1);

  const streak = computeKillScore(100, 5);
  assert.equal(streak.nextCombo, 6);
  assert.ok(streak.points > 100);

  const capped = computeKillScore(100, 50);
  assert.equal(capped.nextCombo, 25);
  assert.equal(capped.points, 300);
});

test('wave progression ramps difficulty across speed, spawn rate, and mix', () => {
  const w1 = getWaveConfig(1);
  const w3 = getWaveConfig(3);
  const w6 = getWaveConfig(6);

  assert.ok(w3.speedMultiplier > w1.speedMultiplier);
  assert.ok(w6.speedMultiplier > w3.speedMultiplier);
  assert.ok(w3.spawnInterval < w1.spawnInterval);
  assert.equal(w1.hasCarrier, false);
  assert.equal(w3.hasCarrier, true);
  assert.equal(w6.hasCarrier, true);

  assert.equal(pickArchetype(w1.archetypeWeights, 0.1), 'scout');
  assert.equal(pickArchetype(w1.archetypeWeights, 0.95), 'turret');
  assert.equal(pickArchetype(w3.archetypeWeights, 0.95), 'lancer');
});

test('hull damage allows reachable defeat without hidden health floor', () => {
  const hit1 = applyDamageToHull(5, 1);
  assert.equal(hit1.hull, 4);
  assert.equal(hit1.isDead, false);

  const lethal = applyDamageToHull(1, 2);
  assert.equal(lethal.hull, 0);
  assert.equal(lethal.isDead, true);
});

test('enemy stats scale cleanly and wave advancement blocks while carrier active', () => {
  const scout1 = getEnemyStats('scout', 1);
  const scout4 = getEnemyStats('scout', 4);
  assert.ok(scout4.hp > scout1.hp);

  assert.equal(shouldTriggerWaveAdvance(10, 10, false), true);
  assert.equal(shouldTriggerWaveAdvance(10, 10, true), false);
  assert.equal(shouldTriggerWaveAdvance(9, 10, false), false);
});

test('HUD formatting and body state mapping helpers work as expected', () => {
  assert.equal(formatScore(12345.7), '12,346');
  assert.equal(formatTimeClock(125), '2:05');
  assert.equal(getBodyDataState('victory'), 'gameover');
  assert.equal(getBodyDataState('gameover'), 'gameover');
  assert.equal(getBodyDataState('playing'), 'playing');
  assert.equal(getBodyDataState('paused'), 'paused');
  assert.equal(getBodyDataState('title'), 'title');
});
