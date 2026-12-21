import { sound } from './audio';
import {
  applyDamageToHull,
  circleIntersects,
  clamp,
  clampDt,
  clampPlayerPosition,
  computeKillScore,
  cycleWeapon,
  getBodyDataState,
  getComboDecayRate,
  getEnemyStats,
  getWaveConfig,
  getWeaponProjectiles,
  normalizeVector,
  pickArchetype,
  shouldTriggerWaveAdvance,
} from './rules';
import {
  BulletEntity,
  EnemyArchetype,
  EnemyEntity,
  FloatingText,
  GamePhase,
  GhostTrail,
  HudSnapshot,
  InputVisualState,
  PLAYER_MAX_HULL,
  PLAYER_RADIUS,
  ParticleSlot,
  PickupEntity,
  PickupKind,
  ShockwaveRing,
  TOTAL_WAVES,
  WEAPON_SPECS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  WeaponMode,
} from './types';

const BEST_SCORE_KEY = 'aerobreaker_flip8_best_v1';
const PARTICLE_POOL_SIZE = 240;

interface CloudPuff {
  x: number;
  y: number;
  r: number;
  speed: number;
  layer: 0 | 1 | 2;
  stretch: number;
  alpha: number;
}

interface SkyIsland {
  x: number;
  y: number;
  w: number;
  h: number;
  speed: number;
  hasTower: boolean;
}

interface EngineCallbacks {
  onHudChange: (snapshot: HudSnapshot) => void;
  onInputVisuals?: (visuals: InputVisualState) => void;
  onMeterUpdate?: (pulseRatio: number, dashRatio: number, pulseReady: boolean, dashReady: boolean) => void;
}

export class Flip8GameEngine {
  private topCanvas: HTMLCanvasElement;
  private topCtx: CanvasRenderingContext2D;
  private radarCanvas: HTMLCanvasElement | null = null;
  private radarCtx: CanvasRenderingContext2D | null = null;
  private callbacks: EngineCallbacks;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private resizeObserver: ResizeObserver | null = null;

  private phase: GamePhase = 'title';
  private score = 0;
  private bestScore = 0;
  private combo = 0;
  private maxCombo = 0;
  private comboTimer = 0;
  private wave = 1;
  private waveKills = 0;
  private waveBannerTimer = 0;
  private waveCarrierSpawned = false;
  private waveClearDelay = 0;
  private elapsedSec = 0;
  private enemiesDefeated = 0;
  private damageTaken = 0;
  private deathDelayTimer = 0;
  private pendingEndPhase: 'victory' | 'gameover' | null = null;

  private spawnTimer = 0.8;
  private nextEnemyId = 1;
  private worldScroll = 0;
  private titleTime = 0;
  private radarSweepAngle = 0;

  private hitstopTimer = 0;
  private trauma = 0;
  private shakeX = 0;
  private shakeY = 0;

  private autoFire = false;
  private hullDamagedIndex = -1;
  private hullDamagedFlashTimer = 0;

  private player = {
    x: WORLD_WIDTH * 0.5,
    y: WORLD_HEIGHT * 0.78,
    vx: 0,
    vy: 0,
    tilt: 0,
    squashX: 1,
    squashY: 1,
    hull: PLAYER_MAX_HULL,
    maxHull: PLAYER_MAX_HULL,
    invulnTimer: 0,
    fireCooldown: 0,
    dashTimer: 0,
    dashCooldown: 0,
    dashBufferTimer: 0,
    dashDirX: 0,
    dashDirY: -1,
    pulseEnergy: 45,
    weapon: 'twin' as WeaponMode,
    hitFlash: 0,
  };

  private enemies: EnemyEntity[] = [];
  private bullets: BulletEntity[] = [];
  private pickups: PickupEntity[] = [];
  private floatingTexts: FloatingText[] = [];
  private shockwaves: ShockwaveRing[] = [];
  private ghosts: GhostTrail[] = [];
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;

  private clouds: CloudPuff[] = [];
  private cloudSprites: Record<0 | 1 | 2, HTMLCanvasElement> | null = null;
  private islands: SkyIsland[] = [];

  // Unified input state
  private keysHeld = new Set<string>();
  private padHeld = new Set<'up' | 'down' | 'left' | 'right' | 'fire' | 'dash' | 'pulse' | 'mode'>();
  private analogX = 0;
  private analogY = 0;
  private analogActive = false;

  private lastVisualKey = '';
  private lastHudPushAt = 0;
  private lastHudSignature = '';
  private lastMeterPushAt = 0;

  constructor(topCanvas: HTMLCanvasElement, callbacks: EngineCallbacks) {
    this.topCanvas = topCanvas;
    const ctx = topCanvas.getContext('2d');
    if (!ctx) throw new Error('Failed to create top 2D canvas context');
    this.topCtx = ctx;
    this.callbacks = callbacks;

    this.bestScore = this.loadBestScore();

    // Pre-allocate zero-GC particle ring buffer
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 3,
        color: '#ffffff',
        life: 0,
        maxLife: 0.4,
        drag: 0.94,
        kind: 'spark',
        angle: 0,
        spin: 0,
      });
    }

    this.initScenery();
    this.syncBodyState();
    this.handleResize();
    this.bindEvents();
    this.pushHud(true);
    this.pushInputVisuals(true);
    this.pushMeters(true);
  }

  attachRadarCanvas(canvas: HTMLCanvasElement | null): void {
    this.radarCanvas = canvas;
    this.radarCtx = canvas ? canvas.getContext('2d') : null;
    if (canvas) {
      this.sizeCanvasToDisplay(canvas);
    }
  }

  private loadBestScore(): number {
    try {
      const raw = localStorage.getItem(BEST_SCORE_KEY);
      const parsed = raw ? Number(raw) : 0;
      return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
    } catch {
      return 0;
    }
  }

  private saveBestScore(score: number): void {
    if (score <= this.bestScore) return;
    this.bestScore = Math.round(score);
    try {
      localStorage.setItem(BEST_SCORE_KEY, String(this.bestScore));
    } catch {
      // Ignore storage failures
    }
  }

  private initScenery(): void {
    this.clouds = [];
    for (let i = 0; i < 24; i++) {
      const layer = (i < 10 ? 0 : i < 18 ? 1 : 2) as 0 | 1 | 2;
      this.clouds.push({
        x: Math.random() * WORLD_WIDTH,
        y: Math.random() * WORLD_HEIGHT,
        r: layer === 0 ? 48 + Math.random() * 44 : layer === 1 ? 30 + Math.random() * 28 : 22 + Math.random() * 20,
        speed: layer === 0 ? 22 + Math.random() * 12 : layer === 1 ? 56 + Math.random() * 24 : 118 + Math.random() * 46,
        layer,
        stretch: 1.35 + Math.random() * 0.65,
        alpha: layer === 0 ? 0.28 : layer === 1 ? 0.42 : 0.2,
      });
    }

    this.islands = [
      { x: 110, y: 120, w: 68, h: 42, speed: 18, hasTower: true },
      { x: 495, y: 310, w: 86, h: 48, speed: 14, hasTower: false },
      { x: 310, y: -40, w: 54, h: 36, speed: 16, hasTower: true },
    ];

    this.buildCloudSprites();
  }

  private buildCloudSprites(): void {
    const createSprite = (layer: 0 | 1 | 2): HTMLCanvasElement => {
      const canvas = document.createElement('canvas');
      canvas.width = 180;
      canvas.height = 100;
      const c = canvas.getContext('2d');
      if (!c) return canvas;
      c.translate(90, 54);
      const s = 38;
      // Sculpted cool periwinkle shadow belly
      c.fillStyle = layer === 0 ? '#7fa6c9' : layer === 1 ? '#9ebdd6' : '#dce8f2';
      c.beginPath();
      c.arc(-s * 0.72, s * 0.18, s * 0.68, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.arc(0, s * 0.08, s * 0.92, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.arc(s * 0.78, s * 0.22, s * 0.62, 0, Math.PI * 2);
      c.fill();
      // Sunlit ivory cumulus crest
      c.fillStyle = layer === 2 ? '#fffaf0' : '#f4f0e4';
      c.beginPath();
      c.arc(-s * 0.62, -s * 0.04, s * 0.58, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.arc(-s * 0.06, -s * 0.22, s * 0.78, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.arc(s * 0.62, 0, s * 0.52, 0, Math.PI * 2);
      c.fill();
      return canvas;
    };

    this.cloudSprites = {
      0: createSprite(0),
      1: createSprite(1),
      2: createSprite(2),
    };
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      if (this.topCanvas.parentElement) {
        this.resizeObserver.observe(this.topCanvas.parentElement);
      }
      if (this.radarCanvas?.parentElement) {
        this.resizeObserver.observe(this.radarCanvas.parentElement);
      }
    }
    window.addEventListener('resize', this.handleResize);
  }

  destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTimestamp) / 1000;
      this.lastTimestamp = now;
      const dt = clampDt(rawDt);

      this.update(dt, now);
      this.renderTopScreen();
      this.renderRadarScreen();

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private sizeCanvasToDisplay(canvas: HTMLCanvasElement): void {
    const parent = canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  private handleResize = (): void => {
    this.sizeCanvasToDisplay(this.topCanvas);
    if (this.radarCanvas) {
      this.sizeCanvasToDisplay(this.radarCanvas);
    }
  };

  private onWindowBlur = (): void => {
    this.clearInputs();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearInputs();
    }
  };

  private clearInputs(): void {
    this.keysHeld.clear();
    this.padHeld.clear();
    this.analogActive = false;
    this.analogX = 0;
    this.analogY = 0;
    this.pushInputVisuals(true);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    const gameCodes = new Set([
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Space',
      'Tab',
    ]);
    if (gameCodes.has(code)) {
      e.preventDefault();
    }

    sound.unlock();

    if (e.repeat) return;

    // Global utility keys
    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        this.startNewGame();
      }
      return;
    }

    if (this.phase === 'victory' || this.phase === 'gameover') {
      if (code === 'Enter' || code === 'Space' || code === 'KeyR') {
        this.startNewGame();
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      this.togglePause();
      return;
    }

    if (code === 'KeyR' && this.phase === 'playing') {
      this.startNewGame();
      return;
    }

    if (this.phase !== 'playing') return;

    this.keysHeld.add(code);

    if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyK') {
      this.triggerDash();
    } else if (code === 'KeyE' || code === 'KeyQ' || code === 'KeyX') {
      this.triggerPulse();
    } else if (code === 'Digit1') {
      this.setWeapon('twin');
    } else if (code === 'Digit2') {
      this.setWeapon('spread');
    } else if (code === 'Digit3') {
      this.setWeapon('lance');
    } else if (code === 'KeyC' || code === 'Tab') {
      this.cyclePlayerWeapon();
    }

    this.pushInputVisuals();
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (this.keysHeld.has(e.code)) {
      this.keysHeld.delete(e.code);
      this.pushInputVisuals();
    }
  };

  // --- Public Controller Deck API ---

  startNewGame(silent = false): void {
    if (!silent) {
      sound.unlock();
      sound.playClick();
    }
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    this.clearInputs();
    this.phase = 'playing';
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.wave = 1;
    this.waveKills = 0;
    this.waveCarrierSpawned = false;
    this.waveClearDelay = 0;
    this.waveBannerTimer = 2.0;
    this.elapsedSec = 0;
    this.enemiesDefeated = 0;
    this.damageTaken = 0;
    this.deathDelayTimer = 0;
    this.pendingEndPhase = null;
    this.spawnTimer = 0.7;
    this.hitstopTimer = 0;
    this.trauma = 0;
    this.hullDamagedIndex = -1;
    this.hullDamagedFlashTimer = 0;

    this.player.x = WORLD_WIDTH * 0.5;
    this.player.y = WORLD_HEIGHT * 0.78;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.tilt = 0;
    this.player.squashX = 1;
    this.player.squashY = 1;
    this.player.hull = PLAYER_MAX_HULL;
    this.player.invulnTimer = 1.1;
    this.player.fireCooldown = 0;
    this.player.dashTimer = 0;
    this.player.dashCooldown = 0;
    this.player.dashBufferTimer = 0;
    this.player.pulseEnergy = 50;
    this.player.weapon = 'twin';
    this.player.hitFlash = 0;

    this.enemies = [];
    this.bullets = [];
    this.pickups = [];
    this.floatingTexts = [];
    this.shockwaves = [];
    this.ghosts = [];
    for (const p of this.particles) p.active = false;

    this.syncBodyState();
    this.pushHud(true);
    this.pushMeters(true);
  }

  returnToTitle(): void {
    sound.unlock();
    sound.playClick();
    this.clearInputs();
    this.phase = 'title';
    this.enemies = [];
    this.bullets = [];
    this.pickups = [];
    this.shockwaves = [];
    this.floatingTexts = [];
    this.ghosts = [];
    this.pendingEndPhase = null;
    this.syncBodyState();
    this.pushHud(true);
  }

  togglePause(): void {
    sound.unlock();
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.clearInputs();
      sound.playClick();
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      sound.playClick();
    }
    this.syncBodyState();
    this.pushHud(true);
  }

  toggleMute(): void {
    sound.unlock();
    sound.toggleMute();
    this.pushHud(true);
  }

  toggleAutoFire(): void {
    sound.unlock();
    sound.playClick();
    this.autoFire = !this.autoFire;
    this.pushHud(true);
  }

  setWeapon(mode: WeaponMode): void {
    sound.unlock();
    if (this.player.weapon === mode) return;
    this.player.weapon = mode;
    sound.playClick();
    this.pushHud(true);
  }

  cyclePlayerWeapon(): void {
    sound.unlock();
    this.player.weapon = cycleWeapon(this.player.weapon);
    sound.playClick();
    this.pushHud(true);
  }

  setPadButton(
    btn: 'up' | 'down' | 'left' | 'right' | 'fire' | 'dash' | 'pulse' | 'mode',
    pressed: boolean
  ): void {
    sound.unlock();
    if (pressed) {
      if (!this.padHeld.has(btn)) {
        this.padHeld.add(btn);
        if (this.phase === 'playing') {
          if (btn === 'dash') this.triggerDash();
          else if (btn === 'pulse') this.triggerPulse();
          else if (btn === 'mode') this.cyclePlayerWeapon();
        } else if (this.phase === 'title' && (btn === 'fire' || btn === 'dash')) {
          this.startNewGame();
        }
      }
    } else {
      this.padHeld.delete(btn);
    }
    this.pushInputVisuals();
  }

  setAnalogStick(dx: number, dy: number, active: boolean): void {
    sound.unlock();
    this.analogActive = active;
    if (active) {
      const deadzone = 0.16;
      const mag = Math.hypot(dx, dy);
      if (mag < deadzone) {
        this.analogX = 0;
        this.analogY = 0;
      } else {
        const norm = clamp(mag, 0, 1);
        this.analogX = (dx / mag) * norm;
        this.analogY = (dy / mag) * norm;
      }
    } else {
      this.analogX = 0;
      this.analogY = 0;
    }
    this.pushInputVisuals();
  }

  triggerDash(): void {
    if (this.phase !== 'playing') return;
    if (this.player.dashCooldown <= 0 && this.player.dashTimer <= 0) {
      this.executeDash();
    } else {
      this.player.dashBufferTimer = 0.14;
    }
  }

  private executeDash(): void {
    const move = this.getMoveIntent();
    const dir = move.mag > 0.1 ? { x: move.x, y: move.y } : { x: 0, y: -1 };
    const norm = normalizeVector(dir.x, dir.y);
    this.player.dashDirX = norm.x;
    this.player.dashDirY = norm.y;
    this.player.dashTimer = 0.16;
    this.player.dashCooldown = 1.05;
    this.player.dashBufferTimer = 0;
    this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.24);
    this.player.squashX = 0.78;
    this.player.squashY = 1.24;
    this.trauma = Math.min(1, this.trauma + 0.14);
    sound.playDash();
    this.spawnBurst(this.player.x, this.player.y + 8, '#7ad5ff', 10, 140, 'spark');
  }

  triggerPulse(): void {
    if (this.phase !== 'playing') return;
    if (this.player.pulseEnergy < 100) return;
    this.player.pulseEnergy = 0;
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.065);
    this.trauma = Math.min(1, this.trauma + 0.55);
    sound.playPulse();

    const pulseRadius = 210;
    this.shockwaves.push({
      x: this.player.x,
      y: this.player.y,
      radius: 16,
      maxRadius: pulseRadius,
      color: '#ffce54',
      life: 0.42,
      maxLife: 0.42,
      lineWidth: 7,
    });
    this.shockwaves.push({
      x: this.player.x,
      y: this.player.y,
      radius: 8,
      maxRadius: pulseRadius * 0.72,
      color: '#fff6d6',
      life: 0.3,
      maxLife: 0.3,
      lineWidth: 3,
    });

    // Clear enemy projectiles inside blast zone
    let cleared = 0;
    this.bullets = this.bullets.filter((b) => {
      if (b.fromPlayer) return true;
      if (circleIntersects(b.x, b.y, b.radius, this.player.x, this.player.y, pulseRadius)) {
        cleared++;
        this.spawnParticle(b.x, b.y, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60, 3.5, '#ffe08a', 0.25, 'spark');
        return false;
      }
      return true;
    });

    // Damage enemies inside pulse radius
    for (const enemy of this.enemies) {
      if (enemy.koTimer > 0) continue;
      if (circleIntersects(enemy.x, enemy.y, enemy.radius, this.player.x, this.player.y, pulseRadius)) {
        this.damageEnemy(enemy, enemy.archetype === 'carrier' ? 85 : 140, true);
      }
    }

    if (cleared > 0) {
      const bonus = cleared * 15;
      this.score += bonus;
      this.saveBestScore(this.score);
      this.floatingTexts.push({
        x: this.player.x,
        y: this.player.y - 26,
        vy: -42,
        text: `EMP +${bonus}`,
        color: '#ffe072',
        life: 0.85,
        maxLife: 0.85,
        scale: 1.05,
      });
    }

    this.pushHud(true);
    this.pushMeters(true);
  }

  private getMoveIntent(): { x: number; y: number; mag: number } {
    let x = 0;
    let y = 0;

    if (this.keysHeld.has('ArrowLeft') || this.keysHeld.has('KeyA') || this.padHeld.has('left')) x -= 1;
    if (this.keysHeld.has('ArrowRight') || this.keysHeld.has('KeyD') || this.padHeld.has('right')) x += 1;
    if (this.keysHeld.has('ArrowUp') || this.keysHeld.has('KeyW') || this.padHeld.has('up')) y -= 1;
    if (this.keysHeld.has('ArrowDown') || this.keysHeld.has('KeyS') || this.padHeld.has('down')) y += 1;

    if (this.analogActive) {
      x += this.analogX;
      y += this.analogY;
    }

    return normalizeVector(clamp(x, -1, 1), clamp(y, -1, 1));
  }

  private isFireHeld(): boolean {
    return (
      this.autoFire ||
      this.keysHeld.has('Space') ||
      this.keysHeld.has('KeyJ') ||
      this.keysHeld.has('KeyZ') ||
      this.padHeld.has('fire')
    );
  }

  private syncBodyState(): void {
    document.body.dataset.state = getBodyDataState(this.phase);
  }

  private pushInputVisuals(force = false): void {
    if (!this.callbacks.onInputVisuals) return;
    const visuals: InputVisualState = {
      up: this.keysHeld.has('ArrowUp') || this.keysHeld.has('KeyW') || this.padHeld.has('up') || this.analogY < -0.35,
      down: this.keysHeld.has('ArrowDown') || this.keysHeld.has('KeyS') || this.padHeld.has('down') || this.analogY > 0.35,
      left: this.keysHeld.has('ArrowLeft') || this.keysHeld.has('KeyA') || this.padHeld.has('left') || this.analogX < -0.35,
      right: this.keysHeld.has('ArrowRight') || this.keysHeld.has('KeyD') || this.padHeld.has('right') || this.analogX > 0.35,
      fire: this.keysHeld.has('Space') || this.keysHeld.has('KeyJ') || this.keysHeld.has('KeyZ') || this.padHeld.has('fire'),
      dash: this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight') || this.keysHeld.has('KeyK') || this.padHeld.has('dash'),
      pulse: this.keysHeld.has('KeyE') || this.keysHeld.has('KeyQ') || this.keysHeld.has('KeyX') || this.padHeld.has('pulse'),
      mode: this.keysHeld.has('KeyC') || this.keysHeld.has('Tab') || this.padHeld.has('mode'),
    };
    const key = `${Number(visuals.up)}${Number(visuals.down)}${Number(visuals.left)}${Number(visuals.right)}${Number(visuals.fire)}${Number(visuals.dash)}${Number(visuals.pulse)}${Number(visuals.mode)}`;
    if (!force && key === this.lastVisualKey) return;
    this.lastVisualKey = key;
    this.callbacks.onInputVisuals(visuals);
  }

  private pushMeters(force = false): void {
    if (!this.callbacks.onMeterUpdate) return;
    const now = performance.now();
    if (!force && now - this.lastMeterPushAt < 40) return;
    this.lastMeterPushAt = now;
    const pulseRatio = clamp(this.player.pulseEnergy / 100, 0, 1);
    const dashRatio = clamp(1 - this.player.dashCooldown / 1.05, 0, 1);
    this.callbacks.onMeterUpdate(pulseRatio, dashRatio, pulseRatio >= 1, dashRatio >= 1);
  }

  private pushHud(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudPushAt < 75) return;

    const waveCfg = getWaveConfig(this.wave);
    const carrier = this.enemies.find((e) => e.archetype === 'carrier' && e.koTimer <= 0);
    const bossHpRatio = carrier ? clamp(carrier.hp / carrier.maxHp, 0, 1) : null;

    const sig = `${this.phase}|${this.score}|${this.bestScore}|${this.combo}|${this.wave}|${this.waveKills}|${this.player.hull}|${this.hullDamagedIndex}|${this.player.weapon}|${this.autoFire}|${sound.isMuted()}|${this.player.pulseEnergy >= 100}|${this.player.dashCooldown <= 0}|${bossHpRatio === null ? 'x' : bossHpRatio.toFixed(2)}`;
    if (!force && sig === this.lastHudSignature) return;
    this.lastHudSignature = sig;
    this.lastHudPushAt = now;

    this.callbacks.onHudChange({
      phase: this.phase,
      score: Math.round(this.score),
      bestScore: Math.round(this.bestScore),
      combo: this.combo,
      maxCombo: this.maxCombo,
      wave: this.wave,
      totalWaves: TOTAL_WAVES,
      waveKills: this.waveKills,
      waveTarget: waveCfg.targetKills,
      hull: this.player.hull,
      maxHull: this.player.maxHull,
      hullDamagedIndex: this.hullDamagedIndex,
      weapon: this.player.weapon,
      muted: sound.isMuted(),
      autoFire: this.autoFire,
      elapsedSec: this.elapsedSec,
      enemiesDefeated: this.enemiesDefeated,
      pulseReady: this.player.pulseEnergy >= 100,
      dashReady: this.player.dashCooldown <= 0,
      damageTaken: this.damageTaken,
      bossHpRatio,
    });
  }

  // --- Simulation Update ---

  private update(dt: number, _now: number): void {
    // Always tick radar sweep smoothly (ambient on title too!)
    this.radarSweepAngle = (this.radarSweepAngle + dt * (this.phase === 'playing' ? 3.2 : 1.5)) % (Math.PI * 2);

    // Real-dt trauma decay & shake
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - dt * 1.9);
      const mag = this.trauma * this.trauma * 10;
      this.shakeX = (Math.random() * 2 - 1) * mag;
      this.shakeY = (Math.random() * 2 - 1) * mag;
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }

    if (this.phase === 'title') {
      this.titleTime += dt;
      this.worldScroll += dt * 78;
      this.updateScenery(dt, 0.72);
      // Graceful autopilot patrol across open sky
      this.player.x = WORLD_WIDTH * 0.5 + Math.sin(this.titleTime * 0.72) * 120;
      this.player.y = WORLD_HEIGHT * 0.66 + Math.sin(this.titleTime * 1.44) * 20;
      this.player.tilt = Math.cos(this.titleTime * 0.72) * 0.45;
      if (Math.random() < 0.45) {
        this.spawnParticle(
          this.player.x + (Math.random() - 0.5) * 8,
          this.player.y + 18,
          (Math.random() - 0.5) * 16,
          120 + Math.random() * 40,
          2.8,
          '#fff6dc',
          0.32,
          'trail'
        );
      }
      this.updateParticles(dt);
      return;
    }

    if (this.phase !== 'playing') {
      return;
    }

    // Handle hitstop pause in simulation while rendering & shake continue
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    if (this.pendingEndPhase) {
      this.deathDelayTimer -= dt;
      this.updateScenery(dt, 0.4);
      this.updateParticles(dt);
      this.updateShockwaves(dt);
      this.updateFloatingTexts(dt);
      if (this.deathDelayTimer <= 0) {
        this.phase = this.pendingEndPhase;
        this.pendingEndPhase = null;
        if (this.phase === 'victory') sound.playVictory();
        else sound.playGameOver();
        this.syncBodyState();
        this.pushHud(true);
      }
      return;
    }

    this.elapsedSec += dt;
    this.worldScroll += dt * 112;
    this.updateScenery(dt, 1.0);

    if (this.waveBannerTimer > 0) this.waveBannerTimer = Math.max(0, this.waveBannerTimer - dt);
    if (this.hullDamagedFlashTimer > 0) {
      this.hullDamagedFlashTimer = Math.max(0, this.hullDamagedFlashTimer - dt);
      if (this.hullDamagedFlashTimer <= 0) this.hullDamagedIndex = -1;
    }

    // Combo decay timer
    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
      }
    }

    this.updatePlayer(dt);
    this.updateSpawning(dt);
    this.updateEnemies(dt);
    this.updateBullets(dt);
    this.updatePickups(dt);
    this.updateGhosts(dt);
    this.updateParticles(dt);
    this.updateShockwaves(dt);
    this.updateFloatingTexts(dt);

    this.pushMeters(false);
    this.pushHud(false);
  }

  private updateScenery(dt: number, mult: number): void {
    for (const c of this.clouds) {
      c.y += c.speed * mult * dt;
      if (c.y - c.r > WORLD_HEIGHT + 24) {
        c.y = -c.r - Math.random() * 40;
        c.x = Math.random() * WORLD_WIDTH;
      }
    }
    for (const isl of this.islands) {
      isl.y += isl.speed * mult * dt;
      if (isl.y - isl.h > WORLD_HEIGHT + 50) {
        isl.y = -isl.h - 40 - Math.random() * 80;
        isl.x = 70 + Math.random() * (WORLD_WIDTH - 140);
      }
    }
  }

  private updatePlayer(dt: number): void {
    const p = this.player;
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    p.hitFlash = Math.max(0, p.hitFlash - dt);

    // Passive pulse drip so players steadily earn EMP charges even during tough evasion
    p.pulseEnergy = Math.min(100, p.pulseEnergy + dt * 2.4);

    if (p.dashBufferTimer > 0) {
      p.dashBufferTimer = Math.max(0, p.dashBufferTimer - dt);
      if (p.dashCooldown <= 0 && p.dashTimer <= 0) {
        this.executeDash();
      }
    }

    if (p.dashTimer > 0) {
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      const dashSpeed = 620;
      p.vx = p.dashDirX * dashSpeed;
      p.vy = p.dashDirY * dashSpeed;
      this.ghosts.push({ x: p.x, y: p.y, tilt: p.tilt, life: 0.18, maxLife: 0.18 });
    } else {
      const move = this.getMoveIntent();
      const targetSpeed = 278;
      const accel = 18;
      const targetVx = move.x * targetSpeed;
      const targetVy = move.y * targetSpeed;
      p.vx += (targetVx - p.vx) * Math.min(1, accel * dt);
      p.vy += (targetVy - p.vy) * Math.min(1, accel * dt);
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const clamped = clampPlayerPosition(p.x, p.y, PLAYER_RADIUS);
    p.x = clamped.x;
    p.y = clamped.y;

    const targetTilt = clamp(p.vx / 260, -1, 1);
    p.tilt += (targetTilt - p.tilt) * Math.min(1, 12 * dt);

    // Exponentially damp squash & stretch back to (1,1)
    p.squashX += (1 - p.squashX) * Math.min(1, 14 * dt);
    p.squashY += (1 - p.squashY) * Math.min(1, 14 * dt);

    // Engine contrail sparks
    if (Math.random() < 0.7) {
      this.spawnParticle(
        p.x + (Math.random() - 0.5) * 6,
        p.y + 15,
        (Math.random() - 0.5) * 18,
        115 + Math.random() * 55,
        2.6,
        p.dashTimer > 0 ? '#8ae0ff' : '#ffd27a',
        0.22,
        'trail'
      );
    }

    // Firing
    if (this.isFireHeld() && p.fireCooldown <= 0 && p.dashTimer <= 0) {
      const spec = WEAPON_SPECS[p.weapon];
      const shots = getWeaponProjectiles(p.weapon);
      for (const s of shots) {
        this.bullets.push({
          x: p.x + s.dx,
          y: p.y + s.dy,
          vx: s.vx,
          vy: s.vy,
          radius: s.radius,
          damage: s.damage,
          fromPlayer: true,
          piercing: s.piercing,
          kind: s.kind,
          age: 0,
          hitIds: s.piercing ? [] : undefined,
        });
      }
      p.fireCooldown = spec.fireInterval;
      p.squashX = 1.07;
      p.squashY = 0.93;
      sound.playShot(p.weapon);
      this.spawnBurst(p.x, p.y - 16, spec.accentColor, 3, 75, 'spark');
    }
  }

  private updateSpawning(dt: number): void {
    const cfg = getWaveConfig(this.wave);
    const activeCarrier = this.enemies.some((e) => e.archetype === 'carrier' && e.koTimer <= 0);

    if (this.waveClearDelay > 0) {
      this.waveClearDelay -= dt;
      if (this.waveClearDelay <= 0) {
        if (this.wave >= TOTAL_WAVES) {
          this.pendingEndPhase = 'victory';
          this.deathDelayTimer = 0.55;
          this.saveBestScore(this.score + this.player.hull * 250);
          this.score += this.player.hull * 250;
          return;
        }
        this.wave += 1;
        this.waveKills = 0;
        this.waveCarrierSpawned = false;
        this.waveBannerTimer = 2.0;
        this.spawnTimer = 0.65;
        sound.playWaveClear();
        this.pushHud(true);
      }
      return;
    }

    if (shouldTriggerWaveAdvance(this.waveKills, cfg.targetKills, activeCarrier)) {
      if (cfg.hasCarrier && !this.waveCarrierSpawned) {
        this.spawnEnemy('carrier');
        this.waveCarrierSpawned = true;
        sound.playTelegraph();
        return;
      }
      this.waveClearDelay = 1.15;
      return;
    }

    this.spawnTimer -= dt;
    const liveCount = this.enemies.filter((e) => e.koTimer <= 0).length;
    if (this.spawnTimer <= 0 && liveCount < cfg.maxConcurrent) {
      const archetype = pickArchetype(cfg.archetypeWeights, Math.random());
      this.spawnEnemy(archetype);
      this.spawnTimer = cfg.spawnInterval * (0.88 + Math.random() * 0.24);
    }
  }

  private spawnEnemy(archetype: EnemyArchetype): void {
    const stats = getEnemyStats(archetype, this.wave);
    const margin = archetype === 'carrier' ? 100 : 48;
    const spawnX =
      archetype === 'carrier' ? WORLD_WIDTH * 0.5 : margin + Math.random() * (WORLD_WIDTH - margin * 2);

    this.enemies.push({
      id: this.nextEnemyId++,
      archetype,
      x: spawnX,
      y: archetype === 'carrier' ? -60 : -28,
      vx: 0,
      vy: 0,
      radius: stats.radius,
      hp: stats.hp,
      maxHp: stats.hp,
      scoreValue: stats.scoreValue,
      age: 0,
      phaseOffset: Math.random() * Math.PI * 2,
      hitFlash: 0,
      koTimer: 0,
      koSpin: 0,
      aiState: 'enter',
      stateTimer: archetype === 'carrier' ? 1.5 : 0.8 + Math.random() * 0.8,
      aimAngle: Math.PI / 2,
      targetX: clamp(spawnX, 85, WORLD_WIDTH - 85),
      targetY: archetype === 'carrier' ? 92 : 76 + Math.random() * 105,
      hasToken: false,
    });
  }

  private countActiveAttackTokens(): number {
    let count = 0;
    for (const e of this.enemies) {
      if (e.koTimer <= 0 && e.hasToken) count++;
    }
    return count;
  }

  private updateEnemies(dt: number): void {
    const cfg = getWaveConfig(this.wave);

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.age += dt;
      e.hitFlash = Math.max(0, e.hitFlash - dt);

      if (e.koTimer > 0) {
        e.koTimer -= dt;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.koSpin += dt * 11;
        if (Math.random() < 0.6) {
          this.spawnParticle(e.x, e.y, (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40, 4.5, '#d6c8b4', 0.36, 'smoke');
        }
        if (e.koTimer <= 0) {
          this.spawnBurst(e.x, e.y, '#ff9c47', 12, 160, 'spark');
          this.enemies.splice(i, 1);
        }
        continue;
      }

      const spd = cfg.speedMultiplier;

      if (e.archetype === 'scout') {
        // Sine-wave swooper
        e.vy = 84 * spd;
        e.vx = Math.sin(e.age * 3.1 + e.phaseOffset) * 92 * spd;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.x = clamp(e.x, 26, WORLD_WIDTH - 26);

        // Occasional single shot if holding token
        e.stateTimer -= dt;
        if (e.stateTimer <= 0 && e.y > 40 && e.y < 290 && this.countActiveAttackTokens() < cfg.attackTokenCap) {
          e.stateTimer = 2.0 / spd;
          const ang = Math.atan2(this.player.y - e.y, this.player.x - e.x);
          this.bullets.push({
            x: e.x,
            y: e.y + 10,
            vx: Math.cos(ang) * 195 * spd,
            vy: Math.sin(ang) * 195 * spd,
            radius: 4.5,
            damage: 1,
            fromPlayer: false,
            piercing: false,
            kind: 'orb',
            age: 0,
          });
        }
      } else if (e.archetype === 'turret') {
        // Hovering armored gunboat with visible amber charge windup
        if (e.aiState === 'enter') {
          const dy = e.targetY - e.y;
          e.y += clamp(dy * 2.6, 48, 125) * dt;
          if (Math.abs(dy) < 6) {
            e.aiState = 'hold';
            e.stateTimer = 0.7;
          }
        } else if (e.aiState === 'hold') {
          e.x += Math.sin(e.age * 1.4 + e.phaseOffset) * 26 * dt;
          e.stateTimer -= dt;
          if (e.stateTimer <= 0 && this.countActiveAttackTokens() < cfg.attackTokenCap) {
            e.aiState = 'windup';
            e.hasToken = true;
            e.stateTimer = 0.55;
            e.aimAngle = Math.atan2(this.player.y - e.y, this.player.x - e.x);
            sound.playTelegraph();
          }
        } else if (e.aiState === 'windup') {
          e.stateTimer -= dt;
          e.aimAngle = Math.atan2(this.player.y - e.y, this.player.x - e.x);
          if (e.stateTimer <= 0) {
            // Fire 3-round aimed flak burst
            for (const offset of [-0.18, 0, 0.18]) {
              const a = e.aimAngle + offset;
              this.bullets.push({
                x: e.x,
                y: e.y + 12,
                vx: Math.cos(a) * 215 * spd,
                vy: Math.sin(a) * 215 * spd,
                radius: 5.5,
                damage: 1,
                fromPlayer: false,
                piercing: false,
                kind: 'flak',
                age: 0,
              });
            }
            e.hasToken = false;
            e.aiState = 'hold';
            e.stateTimer = 1.6 / spd;
          }
        }
      } else if (e.archetype === 'lancer') {
        // Line-of-sight charger with dashed sightline telegraph
        if (e.aiState === 'enter') {
          e.y += 115 * spd * dt;
          if (e.y >= e.targetY) {
            e.aiState = 'windup';
            e.hasToken = true;
            e.stateTimer = 0.65;
            e.aimAngle = Math.atan2(this.player.y - e.y, this.player.x - e.x);
            sound.playTelegraph();
          }
        } else if (e.aiState === 'windup') {
          e.stateTimer -= dt;
          if (e.stateTimer > 0.22) {
            e.aimAngle = Math.atan2(this.player.y - e.y, this.player.x - e.x);
          }
          if (e.stateTimer <= 0) {
            e.aiState = 'attack';
            const speed = 390 * spd;
            e.vx = Math.cos(e.aimAngle) * speed;
            e.vy = Math.sin(e.aimAngle) * speed;
            sound.playDash();
          }
        } else if (e.aiState === 'attack') {
          e.x += e.vx * dt;
          e.y += e.vy * dt;
          if (Math.random() < 0.7) {
            this.spawnParticle(e.x, e.y, -e.vx * 0.1, -e.vy * 0.1, 3, '#f7b940', 0.22, 'spark');
          }
        }
      } else if (e.archetype === 'carrier') {
        // Wave boss dreadnought with radial barrage & windup ring
        if (e.aiState === 'enter') {
          e.y += (e.targetY - e.y) * Math.min(1, 2.2 * dt);
          if (Math.abs(e.y - e.targetY) < 4) {
            e.aiState = 'hold';
            e.stateTimer = 0.9;
          }
        } else if (e.aiState === 'hold') {
          e.x = WORLD_WIDTH * 0.5 + Math.sin(e.age * 0.85) * 165;
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.aiState = 'windup';
            e.stateTimer = 0.65;
            sound.playTelegraph();
          }
        } else if (e.aiState === 'windup') {
          e.x = WORLD_WIDTH * 0.5 + Math.sin(e.age * 0.85) * 165;
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            const count = this.wave >= 6 ? 12 : 9;
            const phase = e.age * 1.3;
            for (let k = 0; k < count; k++) {
              const a = phase + (Math.PI * 2 * k) / count;
              this.bullets.push({
                x: e.x,
                y: e.y + 8,
                vx: Math.cos(a) * 165 * spd,
                vy: Math.sin(a) * 165 * spd,
                radius: 5.5,
                damage: 1,
                fromPlayer: false,
                piercing: false,
                kind: 'flak',
                age: 0,
              });
            }
            e.aiState = 'hold';
            e.stateTimer = 1.45;
          }
        }
      }

      // Check collision with player
      if (
        this.player.invulnTimer <= 0 &&
        circleIntersects(e.x, e.y, e.radius * 0.82, this.player.x, this.player.y, PLAYER_RADIUS * 0.78)
      ) {
        this.damagePlayer();
        if (e.archetype !== 'carrier') {
          this.damageEnemy(e, 45, false);
        }
      }

      // Cull offscreen enemies
      if (e.y > WORLD_HEIGHT + 70 || e.x < -90 || e.x > WORLD_WIDTH + 90) {
        this.enemies.splice(i, 1);
      }
    }
  }

  private damageEnemy(enemy: EnemyEntity, amount: number, fromPulse: boolean): void {
    if (enemy.koTimer > 0) return;
    enemy.hp -= amount;
    enemy.hitFlash = 0.08;
    if (enemy.hp <= 0) {
      enemy.koTimer = enemy.archetype === 'carrier' ? 0.58 : 0.28;
      enemy.hasToken = false;
      enemy.vx = (Math.random() - 0.5) * 95;
      enemy.vy = enemy.archetype === 'carrier' ? -15 : 42;
      const { points, nextCombo } = computeKillScore(enemy.scoreValue, this.combo);
      this.combo = nextCombo;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.comboTimer = getComboDecayRate(this.combo);
      this.score += points;
      this.saveBestScore(this.score);
      this.enemiesDefeated += 1;
      if (enemy.archetype !== 'carrier') {
        this.waveKills += 1;
      }
      this.player.pulseEnergy = Math.min(100, this.player.pulseEnergy + (enemy.archetype === 'carrier' ? 35 : 8));

      const big = enemy.archetype === 'carrier' || enemy.archetype === 'turret';
      if (!fromPulse) {
        this.hitstopTimer = Math.max(this.hitstopTimer, big ? 0.055 : 0.03);
      }
      this.trauma = Math.min(1, this.trauma + (enemy.archetype === 'carrier' ? 0.65 : big ? 0.28 : 0.16));
      sound.playExplosion(big);

      this.shockwaves.push({
        x: enemy.x,
        y: enemy.y,
        radius: 6,
        maxRadius: enemy.archetype === 'carrier' ? 92 : big ? 48 : 30,
        color: enemy.archetype === 'carrier' ? '#ffe072' : '#ff944d',
        life: 0.3,
        maxLife: 0.3,
        lineWidth: big ? 4.5 : 3,
      });

      this.spawnBurst(enemy.x, enemy.y, '#ffb35c', big ? 24 : 12, big ? 210 : 145, 'spark');
      this.spawnBurst(enemy.x, enemy.y, '#4d5360', big ? 10 : 4, 110, 'debris');

      this.floatingTexts.push({
        x: enemy.x,
        y: enemy.y - 8,
        vy: -48,
        text: `+${points}`,
        color: this.combo >= 6 ? '#ffe072' : '#ffffff',
        life: 0.72,
        maxLife: 0.72,
        scale: enemy.archetype === 'carrier' ? 1.35 : 1.0,
      });

      // Drop pickups
      if (enemy.archetype === 'carrier') {
        this.spawnPickup(enemy.x - 18, enemy.y, 'repair');
        this.spawnPickup(enemy.x + 18, enemy.y, 'energy');
      } else {
        const roll = Math.random();
        if (roll < 0.09 && this.player.hull < this.player.maxHull) {
          this.spawnPickup(enemy.x, enemy.y, 'repair');
        } else if (roll < 0.24) {
          this.spawnPickup(enemy.x, enemy.y, 'energy');
        } else if (roll < 0.36) {
          this.spawnPickup(enemy.x, enemy.y, 'score');
        }
      }
    } else {
      sound.playHit(enemy.archetype === 'carrier');
    }
  }

  private spawnPickup(x: number, y: number, kind: PickupKind): void {
    this.pickups.push({
      x: clamp(x, 30, WORLD_WIDTH - 30),
      y,
      vy: 64,
      radius: 11,
      kind,
      age: 0,
    });
  }

  private damagePlayer(): void {
    if (this.player.invulnTimer > 0 || this.pendingEndPhase) return;
    const prevHull = this.player.hull;
    const res = applyDamageToHull(this.player.hull, 1);
    this.player.hull = res.hull;
    this.damageTaken += 1;
    this.hullDamagedIndex = prevHull - 1;
    this.hullDamagedFlashTimer = 0.75;
    this.player.invulnTimer = 1.25;
    this.player.hitFlash = 0.2;
    this.player.squashX = 1.26;
    this.player.squashY = 0.76;
    this.combo = 0;
    this.hitstopTimer = 0.06;
    this.trauma = Math.min(1, this.trauma + 0.55);
    sound.playPlayerHurt();
    this.spawnBurst(this.player.x, this.player.y, '#ff5c47', 18, 190, 'spark');

    this.shockwaves.push({
      x: this.player.x,
      y: this.player.y,
      radius: 8,
      maxRadius: 56,
      color: '#ff6e54',
      life: 0.26,
      maxLife: 0.26,
      lineWidth: 4,
    });

    if (res.isDead) {
      this.pendingEndPhase = 'gameover';
      this.deathDelayTimer = 0.55;
      this.spawnBurst(this.player.x, this.player.y, '#ffb866', 28, 220, 'spark');
      sound.playExplosion(true);
    }

    this.pushHud(true);
  }

  private updateBullets(dt: number): void {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.age += dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      if (b.x < -30 || b.x > WORLD_WIDTH + 30 || b.y < -30 || b.y > WORLD_HEIGHT + 30) {
        this.bullets.splice(i, 1);
        continue;
      }

      if (b.fromPlayer) {
        let remove = false;
        for (const e of this.enemies) {
          if (e.koTimer > 0) continue;
          if (b.hitIds && b.hitIds.includes(e.id)) continue;
          if (circleIntersects(b.x, b.y, b.radius, e.x, e.y, e.radius)) {
            this.damageEnemy(e, b.damage, false);
            this.spawnBurst(b.x, b.y, b.kind === 'lance' ? '#6fd4ff' : '#ffd88a', 4, 95, 'spark');
            if (b.piercing && b.hitIds) {
              b.hitIds.push(e.id);
            } else {
              remove = true;
              break;
            }
          }
        }
        if (remove) {
          this.bullets.splice(i, 1);
        }
      } else {
        if (
          this.player.invulnTimer <= 0 &&
          circleIntersects(b.x, b.y, b.radius, this.player.x, this.player.y, PLAYER_RADIUS * 0.72)
        ) {
          this.bullets.splice(i, 1);
          this.damagePlayer();
        }
      }
    }
  }

  private updatePickups(dt: number): void {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.age += dt;
      pk.y += pk.vy * dt;

      // Gentle magnetic pull when near player
      const dx = this.player.x - pk.x;
      const dy = this.player.y - pk.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 84 && dist > 1) {
        pk.x += (dx / dist) * 195 * dt;
        pk.y += (dy / dist) * 195 * dt;
      }

      if (circleIntersects(pk.x, pk.y, pk.radius + 6, this.player.x, this.player.y, PLAYER_RADIUS)) {
        sound.playPickup();
        if (pk.kind === 'repair') {
          this.player.hull = Math.min(this.player.maxHull, this.player.hull + 1);
          this.floatingTexts.push({ x: pk.x, y: pk.y - 10, vy: -42, text: '+1 HULL', color: '#58e39c', life: 0.75, maxLife: 0.75, scale: 1 });
        } else if (pk.kind === 'energy') {
          this.player.pulseEnergy = Math.min(100, this.player.pulseEnergy + 28);
          this.floatingTexts.push({ x: pk.x, y: pk.y - 10, vy: -42, text: '+EMP', color: '#ffe072', life: 0.75, maxLife: 0.75, scale: 1 });
        } else {
          this.score += 250;
          this.saveBestScore(this.score);
          this.floatingTexts.push({ x: pk.x, y: pk.y - 10, vy: -42, text: '+250', color: '#fff3c4', life: 0.75, maxLife: 0.75, scale: 1 });
        }
        this.spawnBurst(pk.x, pk.y, pk.kind === 'repair' ? '#58e39c' : '#ffe072', 8, 100, 'spark');
        this.pickups.splice(i, 1);
        this.pushHud(true);
        continue;
      }

      if (pk.y > WORLD_HEIGHT + 30) {
        this.pickups.splice(i, 1);
      }
    }
  }

  private updateGhosts(dt: number): void {
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      this.ghosts[i].life -= dt;
      if (this.ghosts[i].life <= 0) this.ghosts.splice(i, 1);
    }
  }

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    color: string,
    maxLife: number,
    kind: ParticleSlot['kind']
  ): void {
    const slot = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.size = size;
    slot.color = color;
    slot.life = maxLife;
    slot.maxLife = maxLife;
    slot.drag = kind === 'smoke' ? 0.92 : kind === 'trail' ? 0.96 : 0.9;
    slot.kind = kind;
    slot.angle = Math.random() * Math.PI * 2;
    slot.spin = (Math.random() - 0.5) * 10;
  }

  private spawnBurst(
    x: number,
    y: number,
    color: string,
    count: number,
    speed: number,
    kind: ParticleSlot['kind']
  ): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.75);
      this.spawnParticle(
        x,
        y,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        kind === 'debris' ? 4 + Math.random() * 3 : 2.5 + Math.random() * 3,
        color,
        0.24 + Math.random() * 0.25,
        kind
      );
    }
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      const damp = Math.pow(p.drag, dt * 60);
      p.vx *= damp;
      p.vy *= damp;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
    }
  }

  private updateShockwaves(dt: number): void {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.shockwaves.splice(i, 1);
        continue;
      }
      const t = 1 - s.life / s.maxLife;
      const ease = 1 - Math.pow(1 - t, 3);
      s.radius = s.maxRadius * ease;
    }
  }

  private updateFloatingTexts(dt: number): void {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      ft.y += ft.vy * dt;
      ft.vy *= Math.pow(0.92, dt * 60);
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
      }
    }
  }

  // --- Top Screen Rendering (Sunlit High-Altitude Sky Sea) ---

  private renderTopScreen(): void {
    const ctx = this.topCtx;
    const cw = this.topCanvas.width;
    const ch = this.topCanvas.height;
    if (cw <= 0 || ch <= 0) return;

    ctx.save();
    // 1. Full-bleed sky gradient across entire physical canvas (zero letterboxing gaps)
    const bgGrad = ctx.createLinearGradient(0, 0, 0, ch);
    bgGrad.addColorStop(0, '#1c4a82');
    bgGrad.addColorStop(0.45, '#3b7fb8');
    bgGrad.addColorStop(0.82, '#8ec0db');
    bgGrad.addColorStop(1, '#e8cda4');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cw, ch);

    // Contain-fit logical 640x480 arena so player, enemies & bullets are 100% visible on both desktop and portrait mobile
    const scaleX = cw / WORLD_WIDTH;
    const scaleY = ch / WORLD_HEIGHT;
    const scale = Math.min(scaleX, scaleY);
    const offsetX = (cw - WORLD_WIDTH * scale) * 0.5;
    const offsetY = (ch - WORLD_HEIGHT * scale) * 0.5;
    ctx.translate(offsetX + this.shakeX * scale, offsetY + this.shakeY * scale);
    ctx.scale(scale, scale);

    // Soft sunlit glow upper-right spanning cleanly past right edge
    const sunGrad = ctx.createRadialGradient(WORLD_WIDTH * 0.85, 68, 12, WORLD_WIDTH * 0.85, 68, 300);
    sunGrad.addColorStop(0, 'rgba(255, 246, 218, 0.36)');
    sunGrad.addColorStop(0.5, 'rgba(255, 224, 168, 0.12)');
    sunGrad.addColorStop(1, 'rgba(255, 224, 168, 0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(WORLD_WIDTH * 0.85, 68, 300, 0, Math.PI * 2);
    ctx.fill();

    // 2. Far parallax clouds
    this.renderCloudLayer(ctx, 0);

    // 3. Distant floating sandstone & brass sky islands
    for (const isl of this.islands) {
      this.renderSkyIsland(ctx, isl);
    }

    // 4. Mid parallax clouds
    this.renderCloudLayer(ctx, 1);

    // Subtle wind speed lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 8; i++) {
      const lx = ((i * 89 + 41) % (WORLD_WIDTH - 40)) + 20;
      const ly = ((this.worldScroll * (1.8 + (i % 3) * 0.5) + i * 77) % (WORLD_HEIGHT + 80)) - 40;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx, ly + 26 + (i % 2) * 14);
      ctx.stroke();
    }

    // 5. Shockwaves
    for (const s of this.shockwaves) {
      const alpha = clamp(s.life / s.maxLife, 0, 1);
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = alpha * 0.88;
      ctx.lineWidth = s.lineWidth * alpha + 0.8;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Pickups
    for (const pk of this.pickups) {
      this.renderPickup(ctx, pk);
    }

    // 7. Enemy telegraph sightlines (under aircraft)
    for (const e of this.enemies) {
      if (e.koTimer > 0) continue;
      if (e.archetype === 'lancer' && e.aiState === 'windup') {
        const pulse = 0.5 + 0.5 * Math.sin(e.age * 36);
        ctx.save();
        ctx.strokeStyle = `rgba(255, 198, 72, ${0.45 + pulse * 0.45})`;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x + Math.cos(e.aimAngle) * 520, e.y + Math.sin(e.aimAngle) * 520);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 8. Dash ghosts
    for (const g of this.ghosts) {
      ctx.save();
      ctx.globalAlpha = (g.life / g.maxLife) * 0.35;
      this.renderPlayerJet(ctx, g.x, g.y, g.tilt, 1, 1, true);
      ctx.restore();
    }

    // 9. Enemies
    for (const e of this.enemies) {
      this.renderEnemy(ctx, e);
    }

    // 10. Player jet
    if (!(this.pendingEndPhase === 'gameover')) {
      const blink = this.player.invulnTimer > 0 && Math.floor(this.player.invulnTimer * 18) % 2 === 0;
      if (!blink || this.phase === 'title') {
        this.renderPlayerJet(
          ctx,
          this.player.x,
          this.player.y,
          this.player.tilt,
          this.player.squashX,
          this.player.squashY,
          this.player.hitFlash > 0
        );
      }
    }

    // 11. Bullets
    for (const b of this.bullets) {
      this.renderBullet(ctx, b);
    }

    // 12. Particles
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      if (p.kind === 'debris') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.fillRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (p.kind === 'smoke' ? 1.5 - alpha * 0.5 : alpha * 0.9 + 0.2), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 13. Near foreground thin mist wisps
    this.renderCloudLayer(ctx, 2);

    // 14. Floating score popups
    for (const ft of this.floatingTexts) {
      const alpha = clamp(ft.life / ft.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(14 * ft.scale)}px "Barlow Condensed", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(18, 28, 46, 0.85)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    // 15. Wave announcement diegetic banner on top-center sky
    if (this.phase === 'playing' && this.waveBannerTimer > 0) {
      const alpha = clamp(Math.min(this.waveBannerTimer, 2.0 - this.waveBannerTimer) * 2.2, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.font = '800 32px "Barlow Condensed", sans-serif';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(18, 30, 50, 0.82)';
      const label = this.wave === TOTAL_WAVES ? 'FINAL WAVE' : `WAVE ${this.wave}`;
      ctx.strokeText(label, WORLD_WIDTH * 0.5, 134);
      ctx.fillStyle = '#fff5dc';
      ctx.fillText(label, WORLD_WIDTH * 0.5, 134);
      ctx.restore();
    }

    ctx.restore();

    // Full-bleed critical low-hull peripheral vignette (1 HP left)
    if (this.phase === 'playing' && this.player.hull === 1) {
      const vig = ctx.createRadialGradient(
        cw * 0.5,
        ch * 0.5,
        Math.min(cw, ch) * 0.32,
        cw * 0.5,
        ch * 0.5,
        Math.max(cw, ch) * 0.68
      );
      vig.addColorStop(0, 'rgba(220, 48, 36, 0)');
      vig.addColorStop(1, 'rgba(220, 48, 36, 0.32)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, cw, ch);
    }
  }

  private renderCloudLayer(ctx: CanvasRenderingContext2D, layer: 0 | 1 | 2): void {
    const sprite = this.cloudSprites?.[layer];
    if (!sprite) return;
    ctx.save();
    ctx.globalAlpha = layer === 0 ? 0.34 : layer === 1 ? 0.48 : 0.18;
    for (const c of this.clouds) {
      if (c.layer !== layer) continue;
      const w = c.r * 2.55;
      const h = c.r * 1.42;
      ctx.drawImage(sprite, c.x - w * 0.5, c.y - h * 0.5, w, h);
    }
    ctx.restore();
  }

  private renderSkyIsland(ctx: CanvasRenderingContext2D, isl: SkyIsland): void {
    ctx.save();
    ctx.translate(isl.x, isl.y);
    ctx.globalAlpha = 0.72;
    // Shadow cliff underside
    ctx.fillStyle = '#475a75';
    ctx.beginPath();
    ctx.ellipse(0, 4, isl.w * 0.5, isl.h * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    // Sunlit plateau
    ctx.fillStyle = '#738f6e';
    ctx.beginPath();
    ctx.ellipse(0, -3, isl.w * 0.46, isl.h * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    if (isl.hasTower) {
      ctx.fillStyle = '#e6dac5';
      ctx.fillRect(-5, -16, 10, 14);
      ctx.fillStyle = '#c45b47';
      ctx.beginPath();
      ctx.moveTo(-7, -16);
      ctx.lineTo(0, -24);
      ctx.lineTo(7, -16);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private renderPlayerJet(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    tilt: number,
    sx: number,
    sy: number,
    flash: boolean
  ): void {
    ctx.save();
    // Ground cloud shadow
    ctx.fillStyle = 'rgba(20, 40, 68, 0.22)';
    ctx.beginPath();
    ctx.ellipse(x + 14, y + 24, 18, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(x, y);
    ctx.scale((1 - Math.abs(tilt) * 0.16) * sx, sy);

    // Thruster flame cone
    const flameLen = 11 + Math.random() * 7 + (this.player.dashTimer > 0 ? 12 : 0);
    ctx.fillStyle = this.player.dashTimer > 0 ? '#74dcff' : '#ffb84d';
    ctx.beginPath();
    ctx.moveTo(-5, 14);
    ctx.lineTo(0, 14 + flameLen);
    ctx.lineTo(5, 14);
    ctx.closePath();
    ctx.fill();

    ctx.lineWidth = 2;
    ctx.strokeStyle = '#182230';

    // Swept main wings
    ctx.fillStyle = flash ? '#ffffff' : '#f2ede2';
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(22, 10);
    ctx.lineTo(15, 15);
    ctx.lineTo(0, 8);
    ctx.lineTo(-15, 15);
    ctx.lineTo(-22, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Vermilion wingtips
    if (!flash) {
      ctx.fillStyle = '#dc4c3a';
      ctx.beginPath();
      ctx.moveTo(-14, 2);
      ctx.lineTo(-22, 10);
      ctx.lineTo(-15, 15);
      ctx.lineTo(-10, 7);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(14, 2);
      ctx.lineTo(22, 10);
      ctx.lineTo(15, 15);
      ctx.lineTo(10, 7);
      ctx.closePath();
      ctx.fill();
    }

    // Center fuselage
    ctx.fillStyle = flash ? '#ffffff' : '#d6dfe8';
    ctx.beginPath();
    ctx.moveTo(0, -21);
    ctx.lineTo(6, -4);
    ctx.lineTo(6, 15);
    ctx.lineTo(0, 18);
    ctx.lineTo(-6, 15);
    ctx.lineTo(-6, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cockpit canopy
    if (!flash) {
      ctx.fillStyle = '#256fa8';
      ctx.beginPath();
      ctx.ellipse(0, -5, 3.2, 6.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a6e0ff';
      ctx.beginPath();
      ctx.ellipse(-1, -7, 1.2, 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private renderEnemy(ctx: CanvasRenderingContext2D, e: EnemyEntity): void {
    ctx.save();
    const flash = e.hitFlash > 0;
    ctx.translate(e.x, e.y);

    if (e.koTimer > 0) {
      ctx.rotate(e.koSpin);
      ctx.scale(clamp(e.koTimer * 3.2, 0.25, 1), clamp(e.koTimer * 3.2, 0.25, 1));
    }

    ctx.lineWidth = 2;
    ctx.strokeStyle = '#182230';

    if (e.archetype === 'scout') {
      // Vermilion delta dart
      ctx.fillStyle = flash ? '#ffffff' : '#cf4b3f';
      ctx.beginPath();
      ctx.moveTo(0, 15);
      ctx.lineTo(14, -10);
      ctx.lineTo(5, -13);
      ctx.lineTo(0, -6);
      ctx.lineTo(-5, -13);
      ctx.lineTo(-14, -10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (!flash) {
        ctx.fillStyle = '#2d3745';
        ctx.beginPath();
        ctx.arc(0, -1, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (e.archetype === 'turret') {
      // Telegraph charging ring
      if (e.aiState === 'windup') {
        const t = 1 - e.stateTimer / 0.55;
        ctx.strokeStyle = '#ffcb4d';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, 26 - t * 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#182230';
        ctx.lineWidth = 2;
      }
      ctx.fillStyle = flash ? '#ffffff' : '#4a5c54';
      ctx.beginPath();
      ctx.roundRect(-16, -13, 32, 26, 6);
      ctx.fill();
      ctx.stroke();

      // Heavy turret dome
      ctx.fillStyle = flash ? '#ffffff' : '#d89b38';
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (e.archetype === 'lancer') {
      ctx.rotate(e.aimAngle - Math.PI / 2);
      ctx.fillStyle = flash ? '#ffffff' : '#2c5ca8';
      ctx.beginPath();
      ctx.moveTo(0, 18);
      ctx.lineTo(11, -12);
      ctx.lineTo(0, -6);
      ctx.lineTo(-11, -12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (!flash) {
        ctx.fillStyle = e.aiState === 'windup' ? '#ffda61' : '#f2c15c';
        ctx.beginPath();
        ctx.moveTo(0, 13);
        ctx.lineTo(4, -3);
        ctx.lineTo(-4, -3);
        ctx.closePath();
        ctx.fill();
      }
    } else if (e.archetype === 'carrier') {
      if (e.aiState === 'windup') {
        ctx.strokeStyle = '#ffd15c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 44 + Math.sin(e.age * 32) * 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#182230';
        ctx.lineWidth = 2;
      }

      // Twin armored wing hulls
      ctx.fillStyle = flash ? '#ffffff' : '#3a4252';
      ctx.beginPath();
      ctx.moveTo(-46, -12);
      ctx.lineTo(46, -12);
      ctx.lineTo(52, 8);
      ctx.lineTo(30, 22);
      ctx.lineTo(-30, 22);
      ctx.lineTo(-52, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Brass upper armor deck
      ctx.fillStyle = flash ? '#ffffff' : '#c98e3e';
      ctx.fillRect(-28, -16, 56, 18);
      ctx.strokeRect(-28, -16, 56, 18);

      // Energy core
      if (!flash) {
        ctx.fillStyle = e.aiState === 'windup' ? '#fff0a3' : '#e1523d';
        ctx.beginPath();
        ctx.arc(0, 6, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Subtle HP bar right above carrier
      const ratio = clamp(e.hp / e.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(15, 22, 34, 0.78)';
      ctx.fillRect(-38, -32, 76, 6);
      ctx.fillStyle = '#f2604c';
      ctx.fillRect(-37, -31, 74 * ratio, 4);
    }

    ctx.restore();
  }

  private renderBullet(ctx: CanvasRenderingContext2D, b: BulletEntity): void {
    ctx.save();
    ctx.translate(b.x, b.y);
    if (b.fromPlayer) {
      if (b.kind === 'lance') {
        ctx.fillStyle = '#1b5f8c';
        ctx.fillRect(-4, -14, 8, 28);
        ctx.fillStyle = '#8ae4ff';
        ctx.fillRect(-2.2, -13, 4.4, 26);
      } else if (b.kind === 'spread') {
        ctx.fillStyle = '#fff0a8';
        ctx.strokeStyle = '#9e5d10';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = '#fff7e8';
        ctx.strokeStyle = '#c43e2d';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(-2.8, -8, 5.6, 16, 3);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = b.kind === 'flak' ? '#ffb740' : '#ff5e47';
      ctx.strokeStyle = '#2b1310';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff6de';
      ctx.beginPath();
      ctx.arc(-1, -1, b.radius * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private renderPickup(ctx: CanvasRenderingContext2D, pk: PickupEntity): void {
    ctx.save();
    const bob = Math.sin(pk.age * 7) * 2.5;
    ctx.translate(pk.x, pk.y + bob);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#182230';

    if (pk.kind === 'repair') {
      ctx.fillStyle = '#36c982';
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-5, -1.8, 10, 3.6);
      ctx.fillRect(-1.8, -5, 3.6, 10);
    } else if (pk.kind === 'energy') {
      ctx.fillStyle = '#f2bf38';
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(10, 0);
      ctx.lineTo(0, 11);
      ctx.lineTo(-10, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff9df';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#fff3c4';
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#d49a26';
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // --- Bottom Screen Live Tactical Radar Renderer ---

  private renderRadarScreen(): void {
    if (!this.radarCanvas || !this.radarCtx) return;
    const ctx = this.radarCtx;
    const w = this.radarCanvas.width;
    const h = this.radarCanvas.height;
    if (w <= 0 || h <= 0) return;

    ctx.save();
    // Crisp dark avionics radar screen background
    ctx.fillStyle = '#091417';
    ctx.fillRect(0, 0, w, h);

    // Grid lines
    ctx.strokeStyle = 'rgba(72, 198, 148, 0.14)';
    ctx.lineWidth = Math.max(1, w / 260);
    const cols = 6;
    const rows = 4;
    for (let i = 1; i < cols; i++) {
      const gx = (w * i) / cols;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let j = 1; j < rows; j++) {
      const gy = (h * j) / rows;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    // Concentric range circles around player on bottom radar
    const px = (this.player.x / WORLD_WIDTH) * w;
    const py = (this.player.y / WORLD_HEIGHT) * h;

    ctx.strokeStyle = 'rgba(72, 198, 148, 0.24)';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, Math.min(w, h) * 0.34, 0, Math.PI * 2);
    ctx.stroke();

    // Sweeping radar cone
    const sweepR = Math.max(w, h) * 0.72;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const sweepGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, sweepR);
    sweepGrad.addColorStop(0, 'rgba(62, 224, 152, 0.28)');
    sweepGrad.addColorStop(1, 'rgba(62, 224, 152, 0)');
    ctx.fillStyle = sweepGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, sweepR, this.radarSweepAngle - 0.55, this.radarSweepAngle);
    ctx.closePath();
    ctx.fill();

    // EMP pulse readiness ring around player
    if (this.phase === 'playing' && this.player.pulseEnergy >= 100) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 208, 84, 0.55)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(px, py, (210 / WORLD_WIDTH) * w, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Pickups as tiny bright diamonds
    for (const pk of this.pickups) {
      const rx = (pk.x / WORLD_WIDTH) * w;
      const ry = (pk.y / WORLD_HEIGHT) * h;
      ctx.fillStyle = pk.kind === 'repair' ? '#58e39c' : '#ffe072';
      ctx.beginPath();
      ctx.arc(rx, ry, Math.max(2.2, w * 0.012), 0, Math.PI * 2);
      ctx.fill();
    }

    // Enemies with archetype shapes & charging warning lines
    for (const e of this.enemies) {
      if (e.koTimer > 0) continue;
      const rx = (e.x / WORLD_WIDTH) * w;
      const ry = (e.y / WORLD_HEIGHT) * h;

      if (e.archetype === 'lancer' && e.aiState === 'windup') {
        ctx.strokeStyle = 'rgba(255, 198, 72, 0.85)';
        ctx.lineWidth = Math.max(1.2, w * 0.008);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + Math.cos(e.aimAngle) * w * 0.6, ry + Math.sin(e.aimAngle) * h * 0.6);
        ctx.stroke();
      }

      if (e.archetype === 'carrier') {
        ctx.strokeStyle = '#ff6b52';
        ctx.fillStyle = 'rgba(255, 92, 68, 0.4)';
        ctx.lineWidth = Math.max(1.6, w * 0.01);
        ctx.beginPath();
        ctx.arc(rx, ry, Math.max(6, w * 0.036), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (e.archetype === 'turret') {
        ctx.fillStyle = e.aiState === 'windup' ? '#ffcf54' : '#d99026';
        const s = Math.max(4.5, w * 0.024);
        ctx.fillRect(rx - s * 0.5, ry - s * 0.5, s, s);
      } else if (e.archetype === 'lancer') {
        ctx.fillStyle = '#5ca8ff';
        const s = Math.max(4, w * 0.02);
        ctx.beginPath();
        ctx.moveTo(rx, ry - s);
        ctx.lineTo(rx + s, ry);
        ctx.lineTo(rx, ry + s);
        ctx.lineTo(rx - s, ry);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = '#ff5e4d';
        ctx.beginPath();
        ctx.arc(rx, ry, Math.max(2.6, w * 0.014), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Player chevron
    const pr = Math.max(4.5, w * 0.026);
    ctx.fillStyle = '#54f0a8';
    ctx.beginPath();
    ctx.moveTo(px, py - pr);
    ctx.lineTo(px + pr * 0.85, py + pr * 0.85);
    ctx.lineTo(px, py + pr * 0.35);
    ctx.lineTo(px - pr * 0.85, py + pr * 0.85);
    ctx.closePath();
    ctx.fill();

    // Subtle radar edge vignette
    ctx.strokeStyle = 'rgba(72, 198, 148, 0.38)';
    ctx.lineWidth = Math.max(1.5, w / 160);
    ctx.strokeRect(0, 0, w, h);

    ctx.restore();
  }
}
