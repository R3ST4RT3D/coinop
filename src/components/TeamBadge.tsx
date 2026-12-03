import type { TeamProfile } from '../engine/types';

interface TeamBadgeProps {
  team: TeamProfile;
  size?: 'sm' | 'md';
  showSeed?: boolean;
}

export function TeamBadge({ team, size = 'md', showSeed = false }: TeamBadgeProps) {
  const dims = size === 'sm' ? 'h-6 px-1.5 text-[10px]' : 'h-7 px-2 text-xs';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border font-mono font-bold tracking-wider uppercase select-none shrink-0 ${dims}`}
      style={{
        backgroundColor: team.badge.accent,
        borderColor: `${team.badge.primary}66`,
        color: team.badge.primary,
      }}
    >
      <span
        className="inline-block h-2 w-2 rotate-45 shrink-0"
        style={{ backgroundColor: team.badge.primary }}
      />
      <span>{team.badge.tag}</span>
      {showSeed && (
        <span className="opacity-65 text-[10px] font-normal">#{team.initialSeed}</span>
      )}
    </span>
  );
}