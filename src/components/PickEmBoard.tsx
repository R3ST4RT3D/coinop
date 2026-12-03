import { useState } from 'react';
import type { PickEmCard, TeamProfile } from '../engine/types';
import type {
  CollisionReport,
  OptimizedPickEmResult,
  PickEmEvaluation,
} from '../engine/optimizer';
import { TeamBadge } from './TeamBadge';

type SlotBucket = 'threeZero' | 'advance' | 'zeroThree';

interface PickEmBoardProps {
  teams: TeamProfile[];
  card: PickEmCard;
  evalFundamental: PickEmEvaluation | null;
  evalMarket: PickEmEvaluation | null;
  collisions: CollisionReport | null;
  optFundamental: OptimizedPickEmResult | null;
  optMarket: OptimizedPickEmResult | null;
  optMinimax: OptimizedPickEmResult | null;
  passThreshold: number;
  onChangeCard: (nextCard: PickEmCard) => void;
}

export function PickEmBoard({
  teams,
  card,
  evalFundamental,
  evalMarket,
  collisions,
  optFundamental,
  optMarket,
  optMinimax,
  passThreshold,
  onChangeCard,
}: PickEmBoardProps) {
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);

  const teamById = new Map(teams.map((t) => [t.id, t]));

  const getTeamBucket = (teamId: string): SlotBucket | null => {
    if (card.threeZero.includes(teamId)) return 'threeZero';
    if (card.advance.includes(teamId)) return 'advance';
    if (card.zeroThree.includes(teamId)) return 'zeroThree';
    return null;
  };

  const handlePlaceInSlot = (targetBucket: SlotBucket, slotIndex: number) => {
    if (!selectedTeamId) return;

    const next: PickEmCard = {
      threeZero: [...card.threeZero],
      advance: [...card.advance],
      zeroThree: [...card.zeroThree],
    };

    const currentBucket = getTeamBucket(selectedTeamId);
    const displacedTeamId = next[targetBucket][slotIndex];

    // If the selected team is already on the card, swap positions cleanly
    if (currentBucket) {
      const oldIdx = next[currentBucket].indexOf(selectedTeamId);
      if (oldIdx !== -1) {
        next[currentBucket][oldIdx] = displacedTeamId;
      }
    }

    next[targetBucket][slotIndex] = selectedTeamId;
    onChangeCard(next);
    setSelectedTeamId(null);
  };

  const renderSlotBox = (bucket: SlotBucket, idx: number, accentClass: string) => {
    const teamId = card[bucket][idx];
    const team = teamId ? teamById.get(teamId) : undefined;
    const hitRate = teamId && evalFundamental ? evalFundamental.slotHitRates[teamId] : undefined;
    const isTargetable = selectedTeamId !== null && selectedTeamId !== teamId;

    return (
      <button
        key={`${bucket}-${idx}`}
        type="button"
        onClick={() => {
          if (isTargetable) {
            handlePlaceInSlot(bucket, idx);
          } else if (teamId) {
            setSelectedTeamId(selectedTeamId === teamId ? null : teamId);
          }
        }}
        className={`group flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left transition ${
          isTargetable
            ? 'border-amber-400 bg-amber-500/15 ring-1 ring-amber-400/50 cursor-pointer'
            : selectedTeamId === teamId
              ? 'border-cyan-400 bg-cyan-500/15'
              : `border-zinc-800 bg-zinc-900/90 hover:border-zinc-600 ${accentClass}`
        }`}
      >
        {team ? (
          <>
            <TeamBadge team={team} size="sm" showSeed />
            <span className="font-mono text-xs tabular-nums text-zinc-300">
              {hitRate !== undefined ? `${(hitRate * 100).toFixed(1)}%` : '--'}
            </span>
          </>
        ) : (
          <span className="font-mono text-xs text-zinc-500">EMPTY SLOT</span>
        )}
      </button>
    );
  };

  const unpickedTeams = teams.filter((t) => getTeamBucket(t.id) === null);

  return (
    <section className="rounded-xl border border-zinc-800/90 bg-[#0d1117]/95 p-4 shadow-xl">
      {/* Header + Auto-Optimize Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
            <h2 className="font-mono text-sm font-bold tracking-wider text-zinc-100 uppercase">
              Active Pick&apos;Em Card
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">
            Click any team chip below or inside a slot, then click a target slot to swap.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {optFundamental && (
            <button
              type="button"
              onClick={() => onChangeCard(optFundamental.card)}
              className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition cursor-pointer"
              title="Maximize pass probability under Fundamental Elo model"
            >
              ⚡ MAX PASS ({(optFundamental.primaryEval.passRate * 100).toFixed(1)}%)
            </button>
          )}
          {optMinimax && optMinimax.minimaxPassRate !== undefined && (
            <button
              type="button"
              onClick={() => onChangeCard(optMinimax.card)}
              className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 font-mono text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition cursor-pointer"
              title="Maximize worst-case pass rate across Fundamental & Market models"
            >
              🛡️ MINIMAX ({(optMinimax.minimaxPassRate * 100).toFixed(1)}%)
            </button>
          )}
          {optMarket && (
            <button
              type="button"
              onClick={() => onChangeCard(optMarket.card)}
              className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 font-mono text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 transition cursor-pointer"
              title="Maximize pass probability under Market Rating model"
            >
              📈 MARKET ({(optMarket.primaryEval.passRate * 100).toFixed(1)}%)
            </button>
          )}
        </div>
      </div>

      {/* Live Pass Rate & Expected Score Telemetry */}
      {evalFundamental && evalMarket && (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5">
            <div className="font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
              Pass Rate (Fund.)
            </div>
            <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-emerald-400">
              {(evalFundamental.passRate * 100).toFixed(1)}%
            </div>
            <div className="font-mono text-[10px] text-zinc-500">
              Need &ge;{passThreshold}/10 pts
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5">
            <div className="font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
              Pass Rate (Market)
            </div>
            <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-cyan-400">
              {(evalMarket.passRate * 100).toFixed(1)}%
            </div>
            <div className="font-mono text-[10px] text-zinc-500">
              Minimax: {(Math.min(evalFundamental.passRate, evalMarket.passRate) * 100).toFixed(1)}%
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5">
            <div className="font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
              Expected Score
            </div>
            <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-amber-300">
              {evalFundamental.expectedScore.toFixed(2)}
              <span className="text-xs font-normal text-zinc-500"> / 10</span>
            </div>
            <div className="font-mono text-[10px] text-zinc-500">
              Mkt: {evalMarket.expectedScore.toFixed(2)} / 10
            </div>
          </div>

          {/* Mini 0..10 Score Histogram */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5">
            <div className="font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
              Score Distribution
            </div>
            <div className="mt-2 flex h-9 items-end gap-1">
              {evalFundamental.scoreDistribution.map((prob, score) => {
                const maxProb = Math.max(...evalFundamental.scoreDistribution, 0.01);
                const heightPct = Math.max(8, Math.round((prob / maxProb) * 100));
                const isPassing = score >= passThreshold;
                return (
                  <div
                    key={score}
                    className="group relative flex-1 flex flex-col items-center"
                    title={`${score} pts: ${(prob * 100).toFixed(1)}%`}
                  >
                    <div
                      className={`w-full rounded-t-sm transition-all ${
                        isPassing ? 'bg-emerald-400/85' : 'bg-zinc-600/70'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 3-0 / Advance / 0-3 Slot Grid */}
      <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* 3-0 Column */}
        <div className="lg:col-span-3 rounded-lg border border-emerald-500/25 bg-emerald-950/10 p-2.5">
          <div className="mb-2 flex items-center justify-between font-mono text-xs font-bold text-emerald-400">
            <span>3-0 UNDEFEATED</span>
            <span className="text-[10px] text-emerald-500/80">2 SLOTS</span>
          </div>
          <div className="flex flex-col gap-2">
            {[0, 1].map((idx) => renderSlotBox('threeZero', idx, 'hover:border-emerald-500/50'))}
          </div>
        </div>

        {/* Advance Column */}
        <div className="lg:col-span-6 rounded-lg border border-amber-500/25 bg-amber-950/10 p-2.5">
          <div className="mb-2 flex items-center justify-between font-mono text-xs font-bold text-amber-300">
            <span>ADVANCE (3-1 OR 3-2 ONLY)</span>
            <span className="text-[10px] text-amber-400/80">6 SLOTS</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {[0, 1, 2, 3, 4, 5].map((idx) =>
              renderSlotBox('advance', idx, 'hover:border-amber-500/50'),
            )}
          </div>
        </div>

        {/* 0-3 Column */}
        <div className="lg:col-span-3 rounded-lg border border-rose-500/25 bg-rose-950/10 p-2.5">
          <div className="mb-2 flex items-center justify-between font-mono text-xs font-bold text-rose-400">
            <span>0-3 ELIMINATED</span>
            <span className="text-[10px] text-rose-500/80">2 SLOTS</span>
          </div>
          <div className="flex flex-col gap-2">
            {[0, 1].map((idx) => renderSlotBox('zeroThree', idx, 'hover:border-rose-500/50'))}
          </div>
        </div>
      </div>

      {/* Unpicked Bench Pool */}
      <div className="mt-3 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-2.5">
        <div className="mb-2 flex items-center justify-between font-mono text-[11px] text-zinc-400">
          <span>UNPICKED BENCH ({unpickedTeams.length} TEAMS)</span>
          {selectedTeamId && (
            <span className="text-amber-300">
              Selected: <strong>{selectedTeamId}</strong> — click any slot above to place
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {unpickedTeams.map((team) => {
            const active = selectedTeamId === team.id;
            return (
              <button
                key={team.id}
                type="button"
                onClick={() => setSelectedTeamId(active ? null : team.id)}
                className={`rounded-md p-0.5 transition cursor-pointer ${
                  active ? 'ring-2 ring-cyan-400 scale-105' : 'opacity-85 hover:opacity-100'
                }`}
              >
                <TeamBadge team={team} size="sm" showSeed />
              </button>
            );
          })}
        </div>
      </div>

      {/* Collision Radar Diagnostic Strip */}
      {collisions && (
        <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
          {[collisions.threeZeroPair, collisions.zeroThreePair].map((pair) => {
            const badgeStyle =
              pair.severity === 'critical'
                ? 'border-rose-500/50 bg-rose-950/30 text-rose-200'
                : pair.severity === 'warning'
                  ? 'border-amber-500/50 bg-amber-950/30 text-amber-200'
                  : 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200';
            return (
              <div key={pair.slot} className={`rounded-lg border px-3 py-2 text-xs ${badgeStyle}`}>
                <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase">
                  <span>RADAR // {pair.slot} PAIR</span>
                  <span>
                    BOTH HIT: {(pair.probBothHit * 100).toFixed(1)}% · &ge;1 HIT:{' '}
                    {(pair.probAtLeastOneHits * 100).toFixed(1)}%
                  </span>
                </div>
                <p className="mt-1 opacity-90">{pair.message}</p>
              </div>
            );
          })}

          {collisions.advanceCannibalizationRisks.length > 0 && (
            <div className="md:col-span-2 rounded-lg border border-amber-500/40 bg-amber-950/25 px-3 py-2 text-xs text-amber-200">
              <span className="font-mono text-[11px] font-bold uppercase">
                ⚠️ 3-0 CANNIBALIZATION WARNING:{' '}
              </span>
              {collisions.advanceCannibalizationRisks.map((r) => r.message).join(' · ')}
            </div>
          )}
        </div>
      )}
    </section>
  );
}