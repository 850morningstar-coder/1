import React from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { formatScore, formatTimeClock } from '../game/rules';
import { HudSnapshot } from '../game/types';

interface TopScreenProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  hud: HudSnapshot;
  onStart: () => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onReturnTitle: () => void;
}

function HullPip({ state }: { state: 'full' | 'cracked' | 'empty' }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 sm:h-6 sm:w-6 shrink-0"
      aria-hidden="true"
    >
      {/* Dark outer silhouette */}
      <path
        d="M12 2.5L20 6.5V12.5C20 17.2 16.5 20.6 12 22C7.5 20.6 4 17.2 4 12.5V6.5L12 2.5Z"
        fill={state === 'full' ? '#dc4c3a' : state === 'cracked' ? '#a63428' : 'rgba(18, 28, 44, 0.58)'}
        stroke="#162233"
        strokeWidth="2"
      />
      {state === 'full' && (
        <>
          <path
            d="M12 4.8L17.6 7.6V12.3C17.6 15.8 15 18.4 12 19.6V4.8Z"
            fill="#f26b54"
          />
          <path
            d="M7.5 8.1L11 6.3V9.3L7.5 10.6V8.1Z"
            fill="#ffd6cc"
          />
        </>
      )}
      {state === 'cracked' && (
        <path
          d="M12.5 5.2L10.5 10.2L13.5 12.4L10.8 18.4"
          fill="none"
          stroke="#fff0d8"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export const TopScreen: React.FC<TopScreenProps> = ({
  canvasRef,
  hud,
  onStart,
  onTogglePause,
  onToggleMute,
  onReturnTitle,
}) => {
  const isPlaying = hud.phase === 'playing';
  const isTitle = hud.phase === 'title';
  const isPaused = hud.phase === 'paused';
  const isVictory = hud.phase === 'victory';
  const isGameOver = hud.phase === 'gameover';

  return (
    <div className="oled-bezel relative w-full h-full rounded-[14px] sm:rounded-[18px] p-1.5 sm:p-2 overflow-hidden">
      <div className="relative w-full h-full rounded-[10px] sm:rounded-[13px] overflow-hidden bg-[#1e4f8a]">
        {/* Isolated 60fps Action Canvas */}
        <canvas
          ref={canvasRef}
          data-testid="top-action-canvas"
          className="block w-full h-full"
        />

        {/* Active Gameplay Perimeter HUD (pointer-events: none wrapper, >=85% clear playfield) */}
        {(isPlaying || isPaused) && (
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-2.5 sm:p-3.5">
            <div className="flex items-start justify-between gap-2">
              {/* Top-left: Hull Pips + Wave */}
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1" aria-label={`Hull ${hud.hull} of ${hud.maxHull}`}>
                  {Array.from({ length: hud.maxHull }).map((_, i) => {
                    const pipState =
                      i < hud.hull
                        ? 'full'
                        : i === hud.hullDamagedIndex
                        ? 'cracked'
                        : 'empty';
                    return <HullPip key={i} state={pipState} />;
                  })}
                  <span className="ml-1.5 text-[11px] font-mono font-bold tracking-wider text-white/95 hud-stroke tabular-nums">
                    {hud.hull}/{hud.maxHull}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-mono font-bold text-[#fff3d6] hud-stroke tabular-nums">
                  <span>W{hud.wave}/{hud.totalWaves}</span>
                  <span aria-hidden="true">·</span>
                  <span>{Math.min(hud.waveKills, hud.waveTarget)}/{hud.waveTarget}</span>
                </div>
              </div>

              {/* Top-right: Score, Combo & Compact Utility Icons */}
              <div className="flex items-start gap-2 sm:gap-3">
                <div className="text-right leading-none">
                  <div
                    data-testid="score-readout"
                    className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight hud-stroke tabular-nums"
                  >
                    {formatScore(hud.score)}
                  </div>
                  <div className="mt-0.5 flex items-center justify-end gap-1.5 text-[11px] font-mono font-bold hud-stroke tabular-nums">
                    {hud.combo > 1 ? (
                      <span className="text-[#ffe072]">x{hud.combo}</span>
                    ) : (
                      <span className="text-white/80">BEST {formatScore(hud.bestScore)}</span>
                    )}
                  </div>
                </div>

                <div className="pointer-events-auto flex items-center gap-1">
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onToggleMute();
                    }}
                    aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
                    className="flex h-8 w-8 items-center justify-center rounded-md bg-[#132338]/75 text-white hover:bg-[#1a304d] transition-colors cursor-pointer"
                  >
                    {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onTogglePause();
                    }}
                    aria-label={isPaused ? 'Resume game' : 'Pause game'}
                    className="flex h-8 w-8 items-center justify-center rounded-md bg-[#132338]/75 text-white hover:bg-[#1a304d] transition-colors cursor-pointer"
                  >
                    {isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onStart();
                    }}
                    aria-label="Restart game"
                    className="flex h-8 w-8 items-center justify-center rounded-md bg-[#132338]/75 text-white hover:bg-[#1a304d] transition-colors cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Title Screen Overlay over calm upper-sky negative space */}
        {isTitle && (
          <div className="absolute inset-0 flex flex-col items-center justify-between py-4 px-4 sm:py-7 sm:px-6 text-center">
            <div className="mt-1 sm:mt-3 flex flex-col items-center">
              {/* Bespoke winged crest inline SVG lockup */}
              <svg
                viewBox="0 0 420 94"
                className="w-[260px] sm:w-[370px] max-w-full drop-shadow-[0_4px_12px_rgba(12,26,48,0.55)]"
                role="img"
                aria-label="AEROBREAKER"
              >
                {/* Winged chevron emblem behind title */}
                <path
                  d="M28 46L96 28L128 46L96 64L28 46Z"
                  fill="#dc4c3a"
                  stroke="#162233"
                  strokeWidth="3.5"
                />
                <path
                  d="M392 46L324 28L292 46L324 64L392 46Z"
                  fill="#dc4c3a"
                  stroke="#162233"
                  strokeWidth="3.5"
                />
                <path
                  d="M62 46L104 35L114 46L104 57L62 46Z"
                  fill="#f7d683"
                />
                <path
                  d="M358 46L316 35L306 46L316 57L358 46Z"
                  fill="#f7d683"
                />
                <rect
                  x="86"
                  y="16"
                  width="248"
                  height="60"
                  rx="8"
                  fill="#152438"
                  stroke="#f4ecd8"
                  strokeWidth="3"
                />
                <text
                  x="210"
                  y="56"
                  textAnchor="middle"
                  fill="#fff8ea"
                  fontFamily="Barlow Condensed, sans-serif"
                  fontWeight="800"
                  fontSize="41"
                  letterSpacing="3"
                >
                  AEROBREAKER
                </text>
              </svg>
            </div>

            <div className="mb-1 sm:mb-2 flex flex-col items-center gap-2 sm:gap-2.5">
              <button
                type="button"
                data-start="true"
                onClick={onStart}
                className="arcade-btn px-8 py-2.5 sm:px-10 sm:py-3 rounded-lg bg-[#dc4c3a] hover:bg-[#e55a47] text-[#fffaf2] font-display text-xl sm:text-2xl font-extrabold tracking-wider shadow-[0_4px_0_#8f281c,0_10px_24px_rgba(12,24,42,0.45)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fff2d2] cursor-pointer whitespace-nowrap"
              >
                Start Flight
              </button>

              <p className="rounded-md bg-[#112033]/58 px-3 py-1 text-[10px] sm:text-xs font-mono font-medium text-[#fff9ec] whitespace-nowrap">
                D-Pad / WASD Move · A / Space Fire · B / Shift Dash · X / E Pulse
              </p>
            </div>
          </div>
        )}

        {/* Single Focused Status Modals (Pause / Victory / Game Over) */}
        {(isPaused || isVictory || isGameOver) && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#0f1b2c]/58 p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-label={isPaused ? 'Game Paused' : isVictory ? 'Stage Clear' : 'Game Over'}
              className="w-full max-w-[330px] rounded-xl bg-[#162336] border-2 border-[#e9dec4]/85 shadow-[0_18px_38px_rgba(0,0,0,0.5)] p-5 text-center text-[#fff8ea]"
            >
              <h2 className="font-display text-3xl font-extrabold tracking-wide text-[#fff6e0]">
                {isPaused ? 'Paused' : isVictory ? 'Sky Cleared' : 'Hull Breached'}
              </h2>

              <div className="mt-3.5 grid grid-cols-3 gap-2 border-y border-white/15 py-3 tabular-nums">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-white/65">Score</div>
                  <div className="font-display text-xl font-bold text-[#ffe072]">{formatScore(hud.score)}</div>
                </div>
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-white/65">
                    {isVictory ? 'Time' : 'Wave'}
                  </div>
                  <div className="font-display text-xl font-bold text-white">
                    {isVictory ? formatTimeClock(hud.elapsedSec) : `${hud.wave}/${hud.totalWaves}`}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-white/65">
                    {isVictory ? 'Hits' : 'Best'}
                  </div>
                  <div className="font-display text-xl font-bold text-white">
                    {isVictory ? hud.damageTaken : formatScore(hud.bestScore)}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-col gap-2">
                {isPaused ? (
                  <>
                    <button
                      type="button"
                      onClick={onTogglePause}
                      className="w-full py-2.5 rounded-lg bg-[#dc4c3a] hover:bg-[#e55a47] text-white font-display text-xl font-bold tracking-wide shadow-[0_3px_0_#8f281c] cursor-pointer whitespace-nowrap"
                    >
                      Resume
                    </button>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={onStart}
                        className="py-2 rounded-lg bg-[#273852] hover:bg-[#314566] text-white font-sans text-sm font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Restart
                      </button>
                      <button
                        type="button"
                        onClick={onReturnTitle}
                        className="py-2 rounded-lg bg-[#273852] hover:bg-[#314566] text-white font-sans text-sm font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Title
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      data-start="true"
                      onClick={onStart}
                      className="w-full py-2.5 rounded-lg bg-[#dc4c3a] hover:bg-[#e55a47] text-white font-display text-xl font-bold tracking-wide shadow-[0_3px_0_#8f281c] cursor-pointer whitespace-nowrap"
                    >
                      {isVictory ? 'Play Again' : 'Try Again'}
                    </button>
                    <button
                      type="button"
                      onClick={onReturnTitle}
                      className="w-full py-2 rounded-lg bg-[#273852] hover:bg-[#314566] text-white font-sans text-sm font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Title Screen
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
