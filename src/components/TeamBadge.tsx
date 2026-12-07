import { useState } from 'react';
import type { Team } from '../types/tournament';

interface TeamBadgeProps {
  team?: Team | null;
  placeholder?: string;
  compact?: boolean;
  showFullName?: boolean;
  formDelta?: number;
}

export function TeamBadge({
  team,
  placeholder = 'TBD',
  compact = false,
  showFullName = false,
  formDelta,
}: TeamBadgeProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (!team) {
    return (
      <span className="inline-flex items-center gap-2 text-slate-500">
        <span
          className={`inline-flex items-center justify-center rounded bg-slate-800/80 font-mono text-[10px] font-semibold text-slate-500 ${
            compact ? 'h-5 w-5' : 'h-6 w-6'
          }`}
        >
          ?
        </span>
        <span className="text-xs font-medium tracking-wide">{placeholder}</span>
      </span>
    );
  }

  const initials = team.shortName.slice(0, 3).toUpperCase();

  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      {team.logo && !imgFailed ? (
        <img
          src={team.logo}
          alt={team.shortName}
          onError={() => setImgFailed(true)}
          className={`shrink-0 object-contain ${compact ? 'h-5 w-5' : 'h-6 w-6'}`}
        />
      ) : (
        <span
          className={`inline-flex shrink-0 items-center justify-center rounded bg-slate-800 font-mono text-[10px] font-bold text-slate-200 ring-1 ring-slate-700/80 ${
            compact ? 'h-5 w-5' : 'h-6 w-6'
          }`}
        >
          {initials}
        </span>
      )}

      <span className="truncate font-semibold text-slate-100">
        {showFullName ? team.name : team.shortName}
      </span>

      {typeof formDelta === 'number' && formDelta !== 0 && (
        <span
          className={`shrink-0 rounded px-1 py-0.5 font-mono text-[10px] font-semibold ${
            formDelta > 0
              ? 'bg-emerald-500/15 text-emerald-300'
              : 'bg-rose-500/15 text-rose-300'
          }`}
          title="Live Major Form Elo shift vs. Pre-Major VRS"
        >
          {formDelta > 0 ? `+${formDelta}` : formDelta}
        </span>
      )}
    </span>
  );
}