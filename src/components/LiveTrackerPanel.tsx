import { useState } from 'react';
import type {
  StageFormatConfig,
  SwissMatch,
  SwissState,
  TeamProfile,
} from '../engine/types';
import { applyRoundResults, generateRoundMatches } from '../engine/swiss';
import type { RootingMatchImpact } from '../engine/optimizer';
import { TeamBadge } from './TeamBadge';

interface LiveTrackerPanelProps {
  teams: TeamProfile[];
  formatConfig: StageFormatConfig;
  baseRound: number;
  lockedWinners: Record<string, string>;
  hasPresetLiveRound1: boolean;
  rootingGuide: RootingMatchImpact[] | null;
  isComputingRooting: boolean;
  onToggleMatchWinner: (matchKey: string, winnerId: string | undefined) => void;
  onApplyLiveRound1Snapshot: () => void;
  onClearLocks: () => void;
  onComputeRooting: () => void;
}

export function LiveTrackerPanel({
  teams,
  formatConfig,
  baseRound,
  lockedWinners,
  hasPresetLiveRound1,
  rootingGuide,
  isComputingRooting,
  onToggleMatchWinner,
  onApplyLiveRound1Snapshot,
  onClearLocks,
  onComputeRooting,
}: LiveTrackerPanelProps) {
  const [expandedRound, setExpandedRound] = useState(false);

  const teamById = new Map(teams.map((t) => [t.id, t]));

  const activeState: SwissState = {
    round: baseRound,
    teams: Object.fromEntries(
      teams.map((t) => [
        t.id,
        {
          id: t.id,
          initialSeed: t.initialSeed,
          wins: 0,
          losses: 0,
          opponents: [],
        },
      ]),
    ),
    matches: [],
  };

  const currentMatches: SwissMatch[] =
    baseRound <= 5 ? generateRoundMatches(activeState, formatConfig) : [];

  const lockedCount = Object.keys(lockedWinners).length;
  const completedInRound: SwissMatch[] = currentMatches.flatMap((m) => {
    const key = `${m.teamAId}::${m.teamBId}`;
    const revKey = `${m.teamBId}::${m.teamAId}`;
    const winnerId = lockedWinners[key] ?? lockedWinners[revKey];
    return winnerId ? [{ ...m, winnerId }] : [];
  });

  const previewAdvancedState =
    baseRound <= 5 && completedInRound.length === currentMatches.length && currentMatches.length > 0
      ? applyRoundResults(activeState, completedInRound)
      : null;

  return (
    <section className="rounded-xl border border-zinc-800/90 bg-[#0d1117]/95 p-4 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
        <div>
          <h2 className="font-mono text-sm font-bold tracking-wider text-zinc-100 uppercase">
            Live Match Locks &amp; Rooting Guide
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Lock completed Round {baseRound} winners to condition odds, or compute pass-rate swings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasPresetLiveRound1 && baseRound === 1 && (
            <button
              type="button"
              onClick={onApplyLiveRound1Snapshot}
              className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 font-mono text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 transition cursor-pointer"
            >
              LOAD R1 RESULTS
            </button>
          )}
          {lockedCount > 0 && (
            <button
              type="button"
              onClick={onClearLocks}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-300 hover:border-zinc-500 transition cursor-pointer"
            >
              CLEAR ({lockedCount})
            </button>
          )}
          <button
            type="button"
            onClick={onComputeRooting}
            disabled={isComputingRooting || baseRound > 5}
            className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 font-mono text-[11px] font-bold text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-40 transition cursor-pointer"
          >
            {isComputingRooting ? 'COMPUTING...' : '🎯 WHO TO ROOT FOR'}
          </button>
        </div>
      </div>

      <div className="mt-3">
        <button
          type="button"
          onClick={() => setExpandedRound((v) => !v)}
          className="flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 font-mono text-xs text-zinc-300 hover:border-zinc-700 cursor-pointer"
        >
          <span>
            ROUND {baseRound} MATCHES ({completedInRound.length}/{currentMatches.length} LOCKED)
          </span>
          <span className="text-[11px] text-zinc-400">{expandedRound ? 'HIDE ▲' : 'EXPAND ▼'}</span>
        </button>

        {expandedRound && (
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {currentMatches.map((m) => {
              const teamA = teamById.get(m.teamAId);
              const teamB = teamById.get(m.teamBId);
              if (!teamA || !teamB) return null;

              const matchKey = `${m.teamAId}::${m.teamBId}`;
              const lockedWinner =
                lockedWinners[matchKey] ?? lockedWinners[`${m.teamBId}::${m.teamAId}`];

              return (
                <div
                  key={matchKey}
                  className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-zinc-950/60 p-2"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onToggleMatchWinner(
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
        )}

        {previewAdvancedState && (
          <div className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-3 py-1.5 font-mono text-[11px] text-emerald-300">
            All Round {baseRound} matches locked — ready for Round {previewAdvancedState.round} pairing tree.
          </div>
        )}
      </div>

      <div className="mt-3">
        <div className="mb-1.5 font-mono text-[11px] tracking-wider text-zinc-400 uppercase">
          Pass-Rate Swing Leaderboard
        </div>
        {!rootingGuide || rootingGuide.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 p-3 text-center font-mono text-xs text-zinc-500">
            Click &ldquo;WHO TO ROOT FOR&rdquo; to rank unplayed matches by Pick&apos;Em pass impact.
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