import React, { useRef } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FlipVertical2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Flip8GameEngine } from '../game/engine';
import { HudSnapshot, InputVisualState, WEAPON_ORDER, WEAPON_SPECS, WeaponMode } from '../game/types';

interface BottomControllerProps {
  engineRef: React.RefObject<Flip8GameEngine | null>;
  radarCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  pulseBarRef: React.RefObject<HTMLDivElement | null>;
  dashBarRef: React.RefObject<HTMLDivElement | null>;
  pulseLabelRef: React.RefObject<HTMLSpanElement | null>;
  dashLabelRef: React.RefObject<HTMLSpanElement | null>;
  hud: HudSnapshot;
  inputVisuals: InputVisualState;
  folded: boolean;
  onToggleFold: () => void;
  onStartOrPause: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
  onToggleAutoFire: () => void;
  onSelectWeapon: (mode: WeaponMode) => void;
}

export const BottomController: React.FC<BottomControllerProps> = ({
  engineRef,
  radarCanvasRef,
  pulseBarRef,
  dashBarRef,
  pulseLabelRef,
  dashLabelRef,
  hud,
  inputVisuals,
  folded,
  onToggleFold,
  onStartOrPause,
  onRestart,
  onToggleMute,
  onToggleAutoFire,
  onSelectWeapon,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);

  const updateStickFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const radius = rect.width * 0.42;
    const dx = (e.clientX - cx) / radius;
    const dy = (e.clientY - cy) / radius;
    engineRef.current?.setAnalogStick(dx, dy, true);
  };

  const handlePadDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    activePointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateStickFromEvent(e);
  };

  const handlePadMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    updateStickFromEvent(e);
  };

  const handlePadUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    activePointerId.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    engineRef.current?.setAnalogStick(0, 0, false);
  };

  const bindActionBtn = (btn: 'fire' | 'dash' | 'pulse' | 'mode') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      engineRef.current?.setPadButton(btn, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      engineRef.current?.setPadButton(btn, false);
    },
    onPointerCancel: () => {
      engineRef.current?.setPadButton(btn, false);
    },
  });

  const bindDirBtn = (dir: 'up' | 'down' | 'left' | 'right') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      engineRef.current?.setPadButton(dir, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      engineRef.current?.setPadButton(dir, false);
    },
    onPointerCancel: () => {
      engineRef.current?.setPadButton(dir, false);
    },
  });

  const isPlaying = hud.phase === 'playing';
  const startLabel =
    hud.phase === 'title' ? 'Start' : isPlaying ? 'Pause' : hud.phase === 'paused' ? 'Resume' : 'Play Again';

  return (
    <div className="oled-bezel relative w-full h-full rounded-[14px] sm:rounded-[18px] p-1.5 sm:p-2 overflow-hidden">
      <div className="controller-deck relative flex h-full w-full flex-col justify-between rounded-[10px] sm:rounded-[13px] px-3 py-2.5 sm:px-5 sm:py-3">
        {/* Responsive Controller Layout: stacked 2-row on mobile (<sm), 3-column handheld deck on desktop (sm+) */}
        <div className="flex flex-1 min-h-0 flex-col justify-between gap-2 sm:grid sm:grid-cols-[176px_1fr_176px] sm:items-center sm:gap-5">
          {/* CENTER / TOP-ON-MOBILE ZONE: Live Tactical Radar + Capacitor Meters + Weapon Selector */}
          <div className="order-1 sm:order-2 flex w-full sm:h-full min-h-0 flex-row sm:flex-col items-stretch justify-center gap-2 sm:gap-2 py-0.5">
            {/* Secondary Live Radar Sub-Screen */}
            <div className="relative h-[86px] w-[116px] shrink-0 sm:h-auto sm:w-full sm:flex-1 sm:min-h-[92px] sm:max-h-[156px] overflow-hidden rounded-lg border border-[#3e9978]/40 bg-[#091417] shadow-[inset_0_2px_8px_rgba(0,0,0,0.85)]">
              <canvas
                ref={radarCanvasRef}
                data-testid="bottom-radar-canvas"
                className="block h-full w-full"
              />
              <div className="pointer-events-none absolute top-1 left-1.5 right-1.5 sm:top-1.5 sm:left-2 sm:right-2 flex items-center justify-between font-mono text-[8px] sm:text-[10px] font-bold tracking-wider text-[#62e6ac]/85">
                <span>RADAR</span>
                <span>{isPlaying ? 'LIVE' : 'STBY'}</span>
              </div>
            </div>

            {/* Meters + Weapon Selector column on mobile / stacked under radar on desktop */}
            <div className="flex flex-1 sm:flex-none min-w-0 flex-col justify-between sm:justify-start gap-1.5 sm:gap-2">
              {/* Ref-driven Capacitor Meters (zero 60Hz React re-renders) */}
              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center justify-between gap-1 font-mono text-[9px] sm:text-[10px] font-bold text-[#f2cd69] whitespace-nowrap">
                    <span>EMP</span>
                    <span ref={pulseLabelRef} className="tabular-nums">45%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#0d1117] border border-white/10">
                    <div
                      ref={pulseBarRef}
                      className="h-full w-full origin-left bg-[#e6b33c]"
                      style={{ transform: 'scaleX(0.45)' }}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center justify-between gap-1 font-mono text-[9px] sm:text-[10px] font-bold text-[#7ad5ff] whitespace-nowrap">
                    <span>DASH</span>
                    <span ref={dashLabelRef} className="tabular-nums">RDY</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#0d1117] border border-white/10">
                    <div
                      ref={dashBarRef}
                      className="h-full w-full origin-left bg-[#3eb0e8]"
                      style={{ transform: 'scaleX(1)' }}
                    />
                  </div>
                </div>
              </div>

              {/* 3-Mode Interactive Weapon Selector */}
              <div className="grid grid-cols-3 gap-1 sm:gap-1.5" role="group" aria-label="Weapon mode selector">
                {WEAPON_ORDER.map((mode) => {
                  const spec = WEAPON_SPECS[mode];
                  const selected = hud.weapon === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      tabIndex={-1}
                      aria-pressed={selected}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onSelectWeapon(mode);
                      }}
                      className={`flex min-h-[38px] sm:min-h-[42px] flex-col items-center justify-center rounded-md px-1.5 py-1 border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#2a3444] border-[#f2ead6]/65 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                          : 'bg-[#171d26] border-white/8 text-[#96a3b5] hover:bg-[#202836]'
                      }`}
                    >
                      <span className="font-display text-sm font-bold leading-none whitespace-nowrap">
                        {spec.label}
                      </span>
                      <span className="mt-0.5 font-mono text-[8px] sm:text-[9px] text-white/65 whitespace-nowrap">
                        [{spec.keyHint}] {spec.role}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Mobile Controls Row Wrapper (uses display:contents on sm+ so left/right sit directly in the 3-col grid) */}
          <div className="order-2 flex items-center justify-between px-1 sm:contents">
            {/* LEFT ZONE: Tactile 8-Way Thumb D-Pad */}
            <div className="sm:order-1 flex flex-col items-center justify-center gap-1.5">
              <div
                ref={padRef}
                onPointerDown={handlePadDown}
                onPointerMove={handlePadMove}
                onPointerUp={handlePadUp}
                onPointerCancel={handlePadUp}
                className="touch-pad relative h-[142px] w-[142px] sm:h-[158px] sm:w-[158px] rounded-full bg-[#0e1218] border border-white/10 shadow-[inset_0_4px_12px_rgba(0,0,0,0.85),0_1px_0_rgba(255,255,255,0.06)] flex items-center justify-center"
                aria-label="Directional control pad"
              >
                {/* Cross recessed bed */}
                <div className="pointer-events-none absolute h-[74%] w-[28%] rounded-md bg-[#171d26]" />
                <div className="pointer-events-none absolute w-[74%] h-[28%] rounded-md bg-[#171d26]" />

                {/* Center pivot dimple */}
                <div className="pointer-events-none absolute h-8 w-8 sm:h-9 sm:w-9 rounded-full bg-[#202733] border border-white/10 shadow-inner" />

                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Move up"
                  data-pressed={inputVisuals.up}
                  {...bindDirBtn('up')}
                  className={`arcade-btn absolute top-1 left-1/2 -translate-x-1/2 flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-t-lg rounded-b-sm cursor-pointer ${
                    inputVisuals.up
                      ? 'bg-[#3b4a5e] text-[#7ae4ff] shadow-[0_0_12px_rgba(122,228,255,0.35)]'
                      : 'bg-[#2a3340] text-[#b4c0cf] shadow-[0_3px_0_#141920]'
                  }`}
                >
                  <ChevronUp className="h-6 w-6" />
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Move down"
                  data-pressed={inputVisuals.down}
                  {...bindDirBtn('down')}
                  className={`arcade-btn absolute bottom-1 left-1/2 -translate-x-1/2 flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-b-lg rounded-t-sm cursor-pointer ${
                    inputVisuals.down
                      ? 'bg-[#3b4a5e] text-[#7ae4ff] shadow-[0_0_12px_rgba(122,228,255,0.35)]'
                      : 'bg-[#2a3340] text-[#b4c0cf] shadow-[0_3px_0_#141920]'
                  }`}
                >
                  <ChevronDown className="h-6 w-6" />
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Move left"
                  data-pressed={inputVisuals.left}
                  {...bindDirBtn('left')}
                  className={`arcade-btn absolute left-1 top-1/2 -translate-y-1/2 flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-l-lg rounded-r-sm cursor-pointer ${
                    inputVisuals.left
                      ? 'bg-[#3b4a5e] text-[#7ae4ff] shadow-[0_0_12px_rgba(122,228,255,0.35)]'
                      : 'bg-[#2a3340] text-[#b4c0cf] shadow-[0_3px_0_#141920]'
                  }`}
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Move right"
                  data-pressed={inputVisuals.right}
                  {...bindDirBtn('right')}
                  className={`arcade-btn absolute right-1 top-1/2 -translate-y-1/2 flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-r-lg rounded-l-sm cursor-pointer ${
                    inputVisuals.right
                      ? 'bg-[#3b4a5e] text-[#7ae4ff] shadow-[0_0_12px_rgba(122,228,255,0.35)]'
                      : 'bg-[#2a3340] text-[#b4c0cf] shadow-[0_3px_0_#141920]'
                  }`}
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              </div>
              <span className="hidden sm:block font-mono text-[10px] tracking-widest text-[#8e9aad]">
                D-PAD / WASD
              </span>
            </div>

            {/* RIGHT ZONE: Tactile A / B / X / Y Action Diamond */}
            <div className="sm:order-3 flex flex-col items-center justify-center gap-1.5">
              <div className="relative h-[142px] w-[142px] sm:h-[158px] sm:w-[158px]">
                {/* X — EMP Pulse (Top) */}
                <button
                  type="button"
                  tabIndex={-1}
                  data-pressed={inputVisuals.pulse}
                  aria-label="Pulse EMP shockwave"
                  {...bindActionBtn('pulse')}
                  className={`arcade-btn absolute top-0 left-1/2 -translate-x-1/2 flex h-12 w-12 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-full border-2 cursor-pointer ${
                    hud.pulseReady
                      ? 'bg-[#e6b33c] border-[#fff0bd] text-[#1a150a] shadow-[0_4px_0_#916b14,0_0_16px_rgba(230,179,60,0.6)]'
                      : 'bg-[#3d382d] border-[#665b45] text-[#c7b999] shadow-[0_4px_0_#1e1b14]'
                  }`}
                >
                  <span className="font-display text-base sm:text-lg font-extrabold leading-none">X</span>
                  <span className="font-mono text-[8px] sm:text-[9px] font-bold leading-none">EMP</span>
                </button>

                {/* Y — Cycle Weapon Mode (Left) */}
                <button
                  type="button"
                  tabIndex={-1}
                  data-pressed={inputVisuals.mode}
                  aria-label="Cycle weapon mode"
                  {...bindActionBtn('mode')}
                  className="arcade-btn absolute left-0 top-1/2 -translate-y-1/2 flex h-12 w-12 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-full border-2 bg-[#4a5568] border-[#9aa7ba] text-white shadow-[0_4px_0_#272d38] cursor-pointer"
                >
                  <span className="font-display text-base sm:text-lg font-extrabold leading-none">Y</span>
                  <span className="font-mono text-[8px] sm:text-[9px] font-bold leading-none">GUN</span>
                </button>

                {/* A — Primary Fire (Right) */}
                <button
                  type="button"
                  tabIndex={-1}
                  data-pressed={inputVisuals.fire}
                  aria-label="Fire weapons"
                  {...bindActionBtn('fire')}
                  className="arcade-btn absolute right-0 top-1/2 -translate-y-1/2 flex h-[54px] w-[54px] sm:h-15 sm:w-15 flex-col items-center justify-center rounded-full border-2 bg-[#dc4c3a] border-[#ff9b8f] text-white shadow-[0_4px_0_#852418] cursor-pointer"
                >
                  <span className="font-display text-lg sm:text-xl font-extrabold leading-none">A</span>
                  <span className="font-mono text-[8px] sm:text-[9px] font-bold leading-none">FIRE</span>
                </button>

                {/* B — Dodge Dash (Bottom) */}
                <button
                  type="button"
                  tabIndex={-1}
                  data-pressed={inputVisuals.dash}
                  aria-label="Dodge dash"
                  {...bindActionBtn('dash')}
                  className={`arcade-btn absolute bottom-0 left-1/2 -translate-x-1/2 flex h-12 w-12 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-full border-2 cursor-pointer ${
                    hud.dashReady
                      ? 'bg-[#2a91cf] border-[#8cdbff] text-white shadow-[0_4px_0_#155178]'
                      : 'bg-[#283b4a] border-[#4b677d] text-[#a0b9cc] shadow-[0_4px_0_#16212a]'
                  }`}
                >
                  <span className="font-display text-base sm:text-lg font-extrabold leading-none">B</span>
                  <span className="font-mono text-[8px] sm:text-[9px] font-bold leading-none">DASH</span>
                </button>
              </div>
              <span className="hidden sm:block font-mono text-[10px] tracking-widest text-[#8e9aad]">
                SPACE / SHIFT / E
              </span>
            </div>
          </div>
        </div>

        {/* Bottom Micro-Switch Utility Row */}
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/8 pt-2">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onStartOrPause();
              }}
              className="flex items-center gap-1 rounded-md bg-[#263040] hover:bg-[#324055] px-2.5 sm:px-3.5 py-1.5 font-mono text-[10px] sm:text-[11px] font-bold text-[#eef2f6] transition-colors cursor-pointer whitespace-nowrap"
            >
              {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              <span>{startLabel}</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-pressed={hud.autoFire}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleAutoFire();
              }}
              className={`rounded-md px-2.5 py-1.5 font-mono text-[10px] sm:text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                hud.autoFire
                  ? 'bg-[#dc4c3a] text-white'
                  : 'bg-[#1e2632] text-[#a6b2c2] hover:bg-[#2a3444]'
              }`}
            >
              Auto-Fire {hud.autoFire ? 'On' : 'Off'}
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              aria-label="Restart run"
              className="flex items-center gap-1 rounded-md bg-[#1e2632] hover:bg-[#2a3444] px-2 sm:px-2.5 py-1.5 font-mono text-[10px] sm:text-[11px] font-bold text-[#b8c4d4] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">Reset</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              aria-label={hud.muted ? 'Unmute sound' : 'Mute sound'}
              className="flex items-center gap-1 rounded-md bg-[#1e2632] hover:bg-[#2a3444] px-2 sm:px-2.5 py-1.5 font-mono text-[10px] sm:text-[11px] font-bold text-[#b8c4d4] cursor-pointer whitespace-nowrap"
            >
              {hud.muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
              <span className="hidden sm:inline">{hud.muted ? 'Muted' : 'Sound'}</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleFold();
              }}
              aria-label={folded ? 'Switch to flat view' : 'Switch to folded clamshell view'}
              className="hidden sm:flex items-center gap-1 rounded-md bg-[#1e2632] hover:bg-[#2a3444] px-2.5 py-1.5 font-mono text-[11px] font-bold text-[#b8c4d4] cursor-pointer whitespace-nowrap"
            >
              <FlipVertical2 className="h-3 w-3" />
              <span>{folded ? 'Flat' : 'Fold'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
