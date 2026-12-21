import React from 'react';

interface FlipHingeProps {
  active: boolean;
}

export const FlipHinge: React.FC<FlipHingeProps> = ({ active }) => {
  return (
    <div
      className="flip8-hinge relative z-20 flex h-5 sm:h-6 w-full shrink-0 items-center justify-between px-4 sm:px-8"
      aria-hidden="true"
    >
      {/* Left knuckle + speaker vent */}
      <div className="flex items-center gap-3">
        <div className="flip8-hinge-knuckle h-full w-10 sm:w-14 rounded-sm" />
        <div className="hidden sm:flex items-center gap-1">
          <span className="h-1 w-3 rounded-full bg-black/60" />
          <span className="h-1 w-3 rounded-full bg-black/60" />
          <span className="h-1 w-3 rounded-full bg-black/60" />
        </div>
      </div>

      {/* Center engraved wordmark & active power slit */}
      <div className="flex items-center gap-2.5">
        <span
          className={`h-1.5 w-1.5 rounded-full transition-colors duration-200 ${
            active ? 'bg-[#54e8a4] shadow-[0_0_6px_rgba(84,232,164,0.85)]' : 'bg-[#4f5968]'
          }`}
        />
        <span className="font-mono text-[10px] sm:text-[11px] font-bold tracking-[0.26em] text-[#b4becd]/80">
          FLIP 8
        </span>
      </div>

      {/* Right speaker vent + knuckle */}
      <div className="flex items-center gap-3">
        <div className="hidden sm:flex items-center gap-1">
          <span className="h-1 w-3 rounded-full bg-black/60" />
          <span className="h-1 w-3 rounded-full bg-black/60" />
          <span className="h-1 w-3 rounded-full bg-black/60" />
        </div>
        <div className="flip8-hinge-knuckle h-full w-10 sm:w-14 rounded-sm" />
      </div>
    </div>
  );
};
