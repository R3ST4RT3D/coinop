import { useEffect, useState } from 'react';
import type {
  StageFormatConfig,
  SwissMatch,
  SwissState,
  TeamProfile,
} from '../engine/types';
import { generateRoundMatches } from '../engine/swiss';
import type { RootingMatchImpact } from '../engine/optimizer';
import { TeamBadge } from './TeamBadge';

interface LiveTrackerPanelProps {
  teams: TeamProfile[];
  formatConfig: StageFormatConfig;
  activeState: SwissState;
  completedByRound: Record<number, Record<string, string>>;
  hasPresetLiveRound1: boolean;
  rootingGuide: RootingMatchImpact[] | null;
  isComputingRooting: boolean;
  onToggleMatchWinner: (round: number, matchKey: string, winnerId: string | undefined) => void;
  onApplyLiveRound1Snapshot: () => void;
  onClearAllLocks: () => void;
  onComputeRooting: () => void;
}

export function LiveTrackerPanel({
  teams,
  formatConfig,
  activeState,
  completedByRound,
  hasPresetLiveRound1,
  rootingGuide,
  isComputingRooting,
  onToggleMatchWinner,
  onApplyLiveRound1Snapshot,
  onClearAllLocks,
  onComputeRooting,
}: LiveTrackerPanelProps) {
  const [expandedRound, setExpandedRound] = useState(true);
  const [selectedRound, setSelectedRound] = useState<number>(activeState.round);

  useEffect(() => {
    setSelectedRound(Math.min(5, activeState.round));
  }, [activeState.round]);

  const teamById = new Map(teams.map((t) => [t.id, t]));
  const totalLocked = Object.values(completedByRound).reduce(
    (sum, r) => sum + Object.keys(r).length,
    0,
  );

  // Reconstruct SwissState up to selectedRound so user can view/edit active or prior rounds
  const currentMatches: SwissMatch[] =
    activeState.round <= 5 ? generateRoundMatches(activeState, formatConfig) : [];

  const activeRoundLocks = completedByRound[activeState.round] ?? {};
  const lockedInActive = currentMatches.filter((m) => {
    const key = `${m.teamAId}::${m.teamBId}`;
    const revKey = `${m.teamBId}::${m.teamAId}`;
    return Boolean(activeRoundLocks[key] ?? activeRoundLocks[revKey]);
  }).length;

  const qualifiedCount = Object.values(activeState.teams).filter((t) => t.wins === 3).length;
  const eliminatedCount = Object.values(activeState.teams).filter((t) => t.losses === 3).length;

  return (
    <section className="rounded-xl border border-zinc-800/90 bg-[#0d1117]/95 p-4 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-mono text-sm font-bold tracking-wider text-zinc-100 uppercase">
              Live Swiss Progression &amp; Rooting
            </h2>
            <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
              {activeState.round > 5 ? 'STAGE COMPLETE' : `ROUND ${activeState.round} ACTIVE`}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">
            Qualified: {qualifiedCount}/8 · Eliminated: {eliminatedCount}/8 · Lock winners to
            auto-advance Swiss rounds.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasPresetLiveRound1 && totalLocked === 0 && (
            <button
              type="button"
              onClick={onApplyLiveRound1Snapshot}
              className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 font-mono text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 transition cursor-pointer"
            >
              LOAD R1 RESULTS
            </button>
          )}
          {totalLocked > 0 && (
            <button
              type="button"
              onClick={onClearAllLocks}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-300 hover:border-zinc-500 transition cursor-pointer"
            >
              RESET ALL ({totalLocked})
            </button>
          )}
          <button
            type="button"
            onClick={onComputeRooting}
            disabled={isComputingRooting || activeState.round > 5}
            className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 font-mono text-[11px] font-bold text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-40 transition cursor-pointer"
          >
            {isComputingRooting ? 'COMPUTING...' : '🎯 WHO TO ROOT FOR'}
          </button>
        </div>
      </div>

      {/* Round Progress Pills */}
      <div className="mt-3 flex items-center gap-1.5 font-mono text-[11px]">
        {[1, 2, 3, 4, 5].map((r) => {
          const isDone = r < activeState.round;
          const isCurrent = r === activeState.round;
          return (
            <button
              key={r}
              type="button"
              onClick={() => {
                setSelectedRound(r);
                setExpandedRound(true);
              }}
              className={`rounded px-2 py-1 border transition cursor-pointer ${
                isCurrent
                  ? 'border-amber-400 bg-amber-500/15 text-amber-200 font-bold'
                  : isDone
                    ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-950/60 text-zinc-500'
              }`}
            >
              R{r} {isDone ? '✓' : isCurrent ? '●' : ''}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setExpandedRound((v) => !v)}
          className="ml-auto rounded border border-zinc-800 bg-zinc-950/70 px-2.5 py-1 text-zinc-400 hover:text-zinc-200 cursor-pointer"
        >
          {expandedRound ? 'HIDE MATCHES ▲' : 'SHOW MATCHES ▼'}
        </button>
      </div>

      {/* Active Round Match Lock Toggles */}
      {expandedRound && activeState.round <= 5 && (
        <div className="mt-2.5">
          <div className="mb-1.5 flex items-center justify-between font-mono text-[11px] text-zinc-400">
            <span>
              ROUND {activeState.round} PAIRINGS ({lockedInActive}/{currentMatches.length} LOCKED)
            </span>
            {selectedRound < activeState.round && (
              <span className="text-emerald-400">
                R{selectedRound} complete — showing live R{activeState.round}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {currentMatches.map((m) => {
              const teamA = teamById.get(m.teamAId);
              const teamB = teamById.get(m.teamBId);
              if (!teamA || !teamB) return null;

              const matchKey = `${m.teamAId}::${m.teamBId}`;
              const lockedWinner =
                activeRoundLocks[matchKey] ?? activeRoundLocks[`${m.teamBId}::${m.teamAId}`];

              return (
                <div
                  key={matchKey}
                  className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-zinc-950/60 p-2"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onToggleMatchWinner(
                        activeState.round,
                        matchKey,
                        lockedWinner === teamA.id ? undefined : teamA.id,
                      )
                    }
                    className={`rounded p-0.5 transition cursor-pointer ${
                      lockedWinner === teamA.id
                        ? 'ring-2 ring-emerald-400 bg-emerald-500/15'
                        : lockedWinner
                          ? 'opacity-40'
                          : 'hover:opacity-100 opacity-85'
                    }`}
                  >
                    <TeamBadge team={teamA} size="sm" />
                  </button>

                  <span className="font-mono text-[10px] text-zinc-500 uppercase">
                    {m.pool}·{m.format}
                  </span>

                  <button
                    type="button"
                    onClick={() =>
                      onToggleMatchWinner(
                        activeState.round,
                        matchKey,
                        lockedWinner === teamB.id ? undefined : teamB.id,
                      )
                    }
                    className={`rounded p-0.5 transition cursor-pointer ${
                      lockedWinner === teamB.id
                        ? 'ring-2 ring-emerald-400 bg-emerald-500/15'
                        : lockedWinner
                          ? 'opacity-40'
                          : 'hover:opacity-100 opacity-85'
                    }`}
                  >
                    <TeamBadge team={teamB} size="sm" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Rooting Guide Impact List */}
      <div className="mt-3">
        <div className="mb-1.5 font-mono text-[11px] tracking-wider text-zinc-400 uppercase">
          Round {Math.min(5, activeState.round)} Pass-Rate Swing Leaderboard
        </div>
        {!rootingGuide || rootingGuide.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 p-3 text-center font-mono text-xs text-zinc-500">
            Click &ldquo;WHO TO ROOT FOR&rdquo; to rank Round {Math.min(5, activeState.round)}{' '}
            matches by Pick&apos;Em pass impact.
          </div>
        ) : (
          <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto pr-1">
            {rootingGuide.map((item) => {
              const swingPct = (item.swing * 100).toFixed(1);
              const ifAPct = (item.passRateIfA * 100).toFixed(1);
              const ifBPct = (item.passRateIfB * 100).toFixed(1);

              return (
                <div
                  key={`${item.round}-${item.teamAId}-${item.teamBId}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/70 px-2.5 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-zinc-100">
                      {item.teamAId} <span className="text-zinc-500 font-normal">vs</span>{' '}
                      {item.teamBId}
                      <span className="ml-2 text-[10px] font-normal text-zinc-400">
                        [{item.pool}]
                      </span>
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-zinc-400">
                      If {item.teamAId}: {ifAPct}% · If {item.teamBId}: {ifBPct}%
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    {item.rootForTeamId ? (
                      <span className="inline-block rounded bg-emerald-500/15 border border-emerald-500/40 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-300">
                        ROOT {item.rootForTeamId} (+{swingPct}%)
                      </span>
                    ) : (
                      <span className="inline-block rounded bg-zinc-800 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                        NEUTRAL ({swingPct}%)
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}