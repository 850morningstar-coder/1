import {
  EnemyArchetype,
  ProjectilePattern,
  WEAPON_ORDER,
  WEAPON_SPECS,
  WaveConfig,
  WeaponMode,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './types';

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function clampDt(rawDt: number): number {
  if (!Number.isFinite(rawDt) || rawDt < 0) return 0;
  return Math.min(rawDt, 0.05);
}

export function normalizeVector(x: number, y: number): { x: number; y: number; mag: number } {
  const mag = Math.hypot(x, y);
  if (mag < 1e-6) {
    return { x: 0, y: 0, mag: 0 };
  }
  return { x: x / mag, y: y / mag, mag };
}

export function clampPlayerPosition(
  x: number,
  y: number,
  radius: number,
  width = WORLD_WIDTH,
  height = WORLD_HEIGHT
): { x: number; y: number } {
  const padX = radius + 12;
  const padTop = radius + 24;
  const padBottom = radius + 16;
  return {
    x: clamp(x, padX, width - padX),
    y: clamp(y, padTop, height - padBottom),
  };
}

export function circleIntersects(
  ax: number,
  ay: number,
  ar: number,
  bx: number,
  by: number,
  br: number
): boolean {
  const dx = ax - bx;
  const dy = ay - by;
  const sum = ar + br;
  return dx * dx + dy * dy <= sum * sum;
}

export function cycleWeapon(current: WeaponMode): WeaponMode {
  const idx = WEAPON_ORDER.indexOf(current);
  return WEAPON_ORDER[(idx + 1) % WEAPON_ORDER.length];
}

export function getWeaponProjectiles(mode: WeaponMode): ProjectilePattern[] {
  const spec = WEAPON_SPECS[mode];
  if (mode === 'twin') {
    return [
      {
        dx: -9,
        dy: -14,
        vx: 0,
        vy: -spec.speed,
        damage: spec.damage,
        radius: spec.projectileRadius,
        piercing: false,
        kind: 'twin',
      },
      {
        dx: 9,
        dy: -14,
        vx: 0,
        vy: -spec.speed,
        damage: spec.damage,
        radius: spec.projectileRadius,
        piercing: false,
        kind: 'twin',
      },
    ];
  }

  if (mode === 'spread') {
    const angles = [-0.34, -0.17, 0, 0.17, 0.34];
    return angles.map((ang) => ({
      dx: Math.sin(ang) * 14,
      dy: -14,
      vx: Math.sin(ang) * spec.speed,
      vy: -Math.cos(ang) * spec.speed,
      damage: spec.damage,
      radius: spec.projectileRadius,
      piercing: false,
      kind: 'spread',
    }));
  }

  // lance: single high-velocity piercing beam bolt
  return [
    {
      dx: 0,
      dy: -20,
      vx: 0,
      vy: -spec.speed,
      damage: spec.damage,
      radius: spec.projectileRadius,
      piercing: true,
      kind: 'lance',
    },
  ];
}

export function computeKillScore(baseValue: number, combo: number): { points: number; nextCombo: number } {
  const safeBase = Math.max(0, Math.round(baseValue));
  const nextCombo = Math.min(25, Math.max(0, combo) + 1);
  const multiplier = 1 + Math.min(2.0, (nextCombo - 1) * 0.12);
  return {
    points: Math.round(safeBase * multiplier),
    nextCombo,
  };
}

export function getComboDecayRate(combo: number): number {
  if (combo <= 0) return 0;
  return 2.6 + Math.min(1.6, combo * 0.08);
}

export function getWaveConfig(waveNumber: number): WaveConfig {
  const wave = Math.max(1, Math.min(6, Math.round(waveNumber)));
  switch (wave) {
    case 1:
      return {
        wave: 1,
        targetKills: 10,
        spawnInterval: 1.35,
        speedMultiplier: 1.0,
        maxConcurrent: 5,
        attackTokenCap: 2,
        hasCarrier: false,
        archetypeWeights: { scout: 80, turret: 20, lancer: 0, carrier: 0 },
      };
    case 2:
      return {
        wave: 2,
        targetKills: 14,
        spawnInterval: 1.15,
        speedMultiplier: 1.1,
        maxConcurrent: 6,
        attackTokenCap: 2,
        hasCarrier: false,
        archetypeWeights: { scout: 56, turret: 28, lancer: 16, carrier: 0 },
      };
    case 3:
      return {
        wave: 3,
        targetKills: 16,
        spawnInterval: 1.0,
        speedMultiplier: 1.18,
        maxConcurrent: 7,
        attackTokenCap: 3,
        hasCarrier: true,
        archetypeWeights: { scout: 45, turret: 30, lancer: 25, carrier: 0 },
      };
    case 4:
      return {
        wave: 4,
        targetKills: 18,
        spawnInterval: 0.9,
        speedMultiplier: 1.25,
        maxConcurrent: 8,
        attackTokenCap: 3,
        hasCarrier: false,
        archetypeWeights: { scout: 38, turret: 30, lancer: 32, carrier: 0 },
      };
    case 5:
      return {
        wave: 5,
        targetKills: 20,
        spawnInterval: 0.82,
        speedMultiplier: 1.32,
        maxConcurrent: 8,
        attackTokenCap: 4,
        hasCarrier: false,
        archetypeWeights: { scout: 32, turret: 32, lancer: 36, carrier: 0 },
      };
    default:
      return {
        wave: 6,
        targetKills: 18,
        spawnInterval: 0.95,
        speedMultiplier: 1.38,
        maxConcurrent: 8,
        attackTokenCap: 4,
        hasCarrier: true,
        archetypeWeights: { scout: 36, turret: 32, lancer: 32, carrier: 0 },
      };
  }
}

export function pickArchetype(
  weights: Record<EnemyArchetype, number>,
  roll: number
): EnemyArchetype {
  const entries: EnemyArchetype[] = ['scout', 'turret', 'lancer'];
  const total = entries.reduce((sum, key) => sum + Math.max(0, weights[key] || 0), 0);
  if (total <= 0) return 'scout';
  let cursor = clamp(roll, 0, 0.9999) * total;
  for (const key of entries) {
    const w = Math.max(0, weights[key] || 0);
    if (cursor < w) return key;
    cursor -= w;
  }
  return 'scout';
}

export function getEnemyStats(
  archetype: EnemyArchetype,
  wave: number
): { hp: number; radius: number; scoreValue: number } {
  const scale = 1 + (Math.max(1, wave) - 1) * 0.14;
  switch (archetype) {
    case 'scout':
      return { hp: Math.round(24 * scale), radius: 13, scoreValue: 100 };
    case 'turret':
      return { hp: Math.round(56 * scale), radius: 17, scoreValue: 220 };
    case 'lancer':
      return { hp: Math.round(38 * scale), radius: 14, scoreValue: 260 };
    case 'carrier':
      return { hp: Math.round((wave >= 6 ? 480 : 320) * (1 + (wave - 3) * 0.08)), radius: 34, scoreValue: 1200 };
  }
}

export function getBodyDataState(phase: string): 'title' | 'playing' | 'paused' | 'gameover' {
  if (phase === 'title') return 'title';
  if (phase === 'playing') return 'playing';
  if (phase === 'paused') return 'paused';
  return 'gameover';
}

export function applyDamageToHull(
  currentHull: number,
  amount: number
): { hull: number; isDead: boolean } {
  const dmg = Math.max(0, Math.round(amount));
  const next = Math.max(0, currentHull - dmg);
  return {
    hull: next,
    isDead: next <= 0,
  };
}

export function formatScore(score: number): string {
  return Math.max(0, Math.round(score)).toLocaleString('en-US');
}

export function formatTimeClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function shouldTriggerWaveAdvance(waveKills: number, waveTarget: number, activeCarrier: boolean): boolean {
  return waveKills >= waveTarget && !activeCarrier;
}
