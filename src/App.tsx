import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BottomController } from './components/BottomController';
import { FlipHinge } from './components/FlipHinge';
import { TopScreen } from './components/TopScreen';
import { Flip8GameEngine } from './game/engine';
import { HudSnapshot, InputVisualState, PLAYER_MAX_HULL, TOTAL_WAVES, WeaponMode } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  score: 0,
  bestScore: 0,
  combo: 0,
  maxCombo: 0,
  wave: 1,
  totalWaves: TOTAL_WAVES,
  waveKills: 0,
  waveTarget: 10,
  hull: PLAYER_MAX_HULL,
  maxHull: PLAYER_MAX_HULL,
  hullDamagedIndex: -1,
  weapon: 'twin',
  muted: false,
  autoFire: false,
  elapsedSec: 0,
  enemiesDefeated: 0,
  pulseReady: false,
  dashReady: true,
  damageTaken: 0,
  bossHpRatio: null,
};

const INITIAL_VISUALS: InputVisualState = {
  up: false,
  down: false,
  left: false,
  right: false,
  fire: false,
  dash: false,
  pulse: false,
  mode: false,
};

export default function App() {
  const topCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<Flip8GameEngine | null>(null);

  const pulseBarRef = useRef<HTMLDivElement | null>(null);
  const dashBarRef = useRef<HTMLDivElement | null>(null);
  const pulseLabelRef = useRef<HTMLSpanElement | null>(null);
  const dashLabelRef = useRef<HTMLSpanElement | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [inputVisuals, setInputVisuals] = useState<InputVisualState>(INITIAL_VISUALS);
  const [folded, setFolded] = useState(false);

  useEffect(() => {
    const topCanvas = topCanvasRef.current;
    if (!topCanvas) return;

    const engine = new Flip8GameEngine(topCanvas, {
      onHudChange: (snapshot) => setHud(snapshot),
      onInputVisuals: (visuals) => setInputVisuals(visuals),
      onMeterUpdate: (pulseRatio, dashRatio, pulseReady, dashReady) => {
        if (pulseBarRef.current) {
          pulseBarRef.current.style.transform = `scaleX(${pulseRatio})`;
          pulseBarRef.current.style.backgroundColor = pulseReady ? '#ffdf6b' : '#d49d2d';
        }
        if (pulseLabelRef.current) {
          pulseLabelRef.current.textContent = pulseReady ? 'READY' : `${Math.round(pulseRatio * 100)}%`;
        }
        if (dashBarRef.current) {
          dashBarRef.current.style.transform = `scaleX(${dashRatio})`;
          dashBarRef.current.style.backgroundColor = dashReady ? '#56cfff' : '#316a8a';
        }
        if (dashLabelRef.current) {
          dashLabelRef.current.textContent = dashReady ? 'RDY' : `${Math.round(dashRatio * 100)}%`;
        }
      },
    });

    engine.attachRadarCanvas(radarCanvasRef.current);
    engineRef.current = engine;
    engine.start();

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      engine.startNewGame(true);
    }

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback(() => {
    engineRef.current?.startNewGame();
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleStartOrPause = useCallback(() => {
    const phase = hud.phase;
    if (phase === 'title' || phase === 'victory' || phase === 'gameover') {
      engineRef.current?.startNewGame();
    } else {
      engineRef.current?.togglePause();
    }
  }, [hud.phase]);

  const handleReturnTitle = useCallback(() => {
    engineRef.current?.returnToTitle();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleToggleAutoFire = useCallback(() => {
    engineRef.current?.toggleAutoFire();
  }, []);

  const handleSelectWeapon = useCallback((mode: WeaponMode) => {
    engineRef.current?.setWeapon(mode);
  }, []);

  const handleToggleFold = useCallback(() => {
    setFolded((prev) => !prev);
  }, []);

  return (
    <main className="studio-backdrop flex h-dvh w-full items-center justify-center p-0 sm:p-4 lg:p-5 overflow-hidden">
      {/* FLIP 8 Dual-Screen Clamshell Device */}
      <div
        className={`flip8-stage flex h-full w-full flex-col sm:max-w-[820px] sm:max-h-[850px] ${
          folded ? 'flip8-folded' : ''
        }`}
        aria-label="Flip 8 dual-screen arcade console"
      >
        {/* TOP SCREEN: Action Display Lid */}
        <section
          aria-label="Top action display"
          className="flip8-top-lid flip8-shell-top relative flex flex-[1.2] min-h-0 flex-col p-2 sm:p-3 sm:rounded-t-[28px] rounded-b-[4px]"
        >
          {/* Subtle top camera sensor notch bezel accent */}
          <div className="mb-1 hidden sm:flex items-center justify-center">
            <span className="h-1.5 w-1.5 rounded-full bg-[#12161d] ring-1 ring-white/10" aria-hidden="true" />
          </div>
          <div className="flex-1 min-h-0 w-full">
            <TopScreen
              canvasRef={topCanvasRef}
              hud={hud}
              onStart={handleStart}
              onTogglePause={handleTogglePause}
              onToggleMute={handleToggleMute}
              onReturnTitle={handleReturnTitle}
            />
          </div>
        </section>

        {/* MACHINED HINGE */}
        <FlipHinge active={hud.phase === 'playing'} />

        {/* BOTTOM SCREEN: Tactile Interactive Controller Deck */}
        <section
          aria-label="Bottom controller screen"
          className="flip8-bottom-deck flip8-shell-bottom relative flex flex-[1.0] min-h-[308px] sm:min-h-[300px] flex-col p-2 sm:p-3 rounded-t-[4px] sm:rounded-b-[28px]"
        >
          <div className="flex-1 min-h-0 w-full">
            <BottomController
              engineRef={engineRef}
              radarCanvasRef={radarCanvasRef}
              pulseBarRef={pulseBarRef}
              dashBarRef={dashBarRef}
              pulseLabelRef={pulseLabelRef}
              dashLabelRef={dashLabelRef}
              hud={hud}
              inputVisuals={inputVisuals}
              folded={folded}
              onToggleFold={handleToggleFold}
              onStartOrPause={handleStartOrPause}
              onRestart={handleStart}
              onToggleMute={handleToggleMute}
              onToggleAutoFire={handleToggleAutoFire}
              onSelectWeapon={handleSelectWeapon}
            />
          </div>
        </section>
      </div>
    </main>
  );
}
