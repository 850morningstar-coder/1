export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type WeaponMode = 'twin' | 'spread' | 'lance';

export type EnemyArchetype = 'scout' | 'turret' | 'lancer' | 'carrier';

export type PickupKind = 'repair' | 'energy' | 'score';

export interface WeaponSpec {
  id: WeaponMode;
  label: string;
  role: string;
  keyHint: string;
  fireInterval: number;
  damage: number;
  speed: number;
  accentColor: string;
  projectileRadius: number;
}

export interface ProjectilePattern {
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  damage: number;
  radius: number;
  piercing: boolean;
  kind: WeaponMode;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tilt: number;
  squashX: number;
  squashY: number;
  hull: number;
  maxHull: number;
  invulnTimer: number;
  fireCooldown: number;
  dashTimer: number;
  dashCooldown: number;
  dashBufferTimer: number;
  dashDirX: number;
  dashDirY: number;
  pulseEnergy: number; // 0..100
  weapon: WeaponMode;
  hitFlash: number;
}

export interface EnemyEntity {
  id: number;
  archetype: EnemyArchetype;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  scoreValue: number;
  age: number;
  phaseOffset: number;
  hitFlash: number;
  koTimer: number; // > 0 when tumbling out before removal
  koSpin: number;
  // Archetype AI states
  aiState: 'enter' | 'hold' | 'windup' | 'attack' | 'retreat';
  stateTimer: number;
  aimAngle: number;
  targetX: number;
  targetY: number;
  hasToken: boolean;
}

export interface BulletEntity {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  fromPlayer: boolean;
  piercing: boolean;
  kind: WeaponMode | 'flak' | 'orb';
  age: number;
  hitIds?: number[];
}

export interface PickupEntity {
  x: number;
  y: number;
  vy: number;
  radius: number;
  kind: PickupKind;
  age: number;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
  lineWidth: number;
}

export interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  drag: number;
  kind: 'spark' | 'smoke' | 'debris' | 'trail';
  angle: number;
  spin: number;
}

export interface GhostTrail {
  x: number;
  y: number;
  tilt: number;
  life: number;
  maxLife: number;
}

export interface WaveConfig {
  wave: number;
  targetKills: number;
  spawnInterval: number;
  speedMultiplier: number;
  maxConcurrent: number;
  attackTokenCap: number;
  hasCarrier: boolean;
  archetypeWeights: Record<EnemyArchetype, number>;
}

export interface HudSnapshot {
  phase: GamePhase;
  score: number;
  bestScore: number;
  combo: number;
  maxCombo: number;
  wave: number;
  totalWaves: number;
  waveKills: number;
  waveTarget: number;
  hull: number;
  maxHull: number;
  hullDamagedIndex: number; // for cracked pip display (-1 if none)
  weapon: WeaponMode;
  muted: boolean;
  autoFire: boolean;
  elapsedSec: number;
  enemiesDefeated: number;
  pulseReady: boolean;
  dashReady: boolean;
  damageTaken: number;
  bossHpRatio: number | null;
}

export interface InputVisualState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  fire: boolean;
  dash: boolean;
  pulse: boolean;
  mode: boolean;
}

export const WORLD_WIDTH = 640;
export const WORLD_HEIGHT = 480;
export const PLAYER_RADIUS = 13;
export const PLAYER_MAX_HULL = 5;
export const TOTAL_WAVES = 6;

export const WEAPON_SPECS: Record<WeaponMode, WeaponSpec> = {
  twin: {
    id: 'twin',
    label: 'Twin',
    role: 'Rapid',
    keyHint: '1',
    fireInterval: 0.115,
    damage: 14,
    speed: 620,
    accentColor: '#e1523d',
    projectileRadius: 4.5,
  },
  spread: {
    id: 'spread',
    label: 'Spread',
    role: 'Volley',
    keyHint: '2',
    fireInterval: 0.215,
    damage: 10,
    speed: 540,
    accentColor: '#d99026',
    projectileRadius: 4,
  },
  lance: {
    id: 'lance',
    label: 'Lance',
    role: 'Pierce',
    keyHint: '3',
    fireInterval: 0.29,
    damage: 34,
    speed: 820,
    accentColor: '#2494d4',
    projectileRadius: 5.5,
  },
};

export const WEAPON_ORDER: WeaponMode[] = ['twin', 'spread', 'lance'];
