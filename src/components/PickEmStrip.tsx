import { useState } from 'react';
import type { TeamRating } from '../engine/ratings';
import type {
  PlayoffSimulationResult,
  SwissSimulationResult,
} from '../engine/simulator';
import type { SlotStatus } from '../engine/swiss';
import type {
  ModelMode,
  PlayoffPickEmCard,
  StageConfig,
  SwissPickEmCard,
  Team,
} from '../types/tournament';
import { TeamBadge } from './TeamBadge';

type ActiveSlotTarget =
  | { kind: 'threeZero'; index: 0 | 1; label: string }
  | { kind: 'advance'; index: 0 | 1 | 2 | 3 | 4 | 5; label: string }
  | { kind: 'zeroThree'; index: 0 | 1; label: string }
  | { kind: 'qf'; index: 0 | 1 | 2 | 3; label: string }
  | { kind: 'sf'; index: 0 | 1; label: string }
  | { kind: 'gf'; index: 0; label: string };

interface PickEmStripProps {
  stage: StageConfig;
  teams: Record<string, Team>;
  ratings: Record<string, TeamRating>;
  modelMode: ModelMode;
  onModelModeChange: (mode: ModelMode) => void;
  swissCard: SwissPickEmCard;
  swissStatuses: {
    threeZero: [SlotStatus, SlotStatus];
    advance: [SlotStatus, SlotStatus, SlotStatus, SlotStatus, SlotStatus, SlotStatus];
    zeroThree: [SlotStatus, SlotStatus];
    clinchedCount: number;
    deadCount: number;
  } | null;
  swissSim: SwissSimulationResult | null;
  onUpdateSwissCard: (next: SwissPickEmCard) => void;
  playoffCard: PlayoffPickEmCard;
  playoffStatuses: {
    qf: [SlotStatus, SlotStatus, SlotStatus, SlotStatus];
    sf: [SlotStatus, SlotStatus];
    champion: SlotStatus;
  } | null;
  playoffSim: PlayoffSimulationResult | null;
  onUpdatePlayoffCard: (next: PlayoffPickEmCard) => void;
  isCustomized: boolean;
  onUseEnginePicks: () => void;
}

function pct(value: number | undefined): string {
  if (value === undefined || Number.isNaN(value)) return '—';
  return `${Math.round(value * 100)}%`;
}

function slotStyle(status: SlotStatus, isSelected: boolean): string {
  const ring = isSelected ? 'ring-2 ring-sky-400' : '';
  if (status === 'clinched') {
    return `border-emerald-500/60 bg-emerald-500/15 text-emerald-100 ${ring}`;
  }
  if (status === 'dead') {
    return `border-rose-500/50 bg-rose-500/10 text-rose-200/80 ${ring}`;
  }
  if (status === 'alive') {
    return `border-amber-400/40 bg-slate-800/90 text-slate-100 hover:border-slate-500 ${ring}`;
  }
  return `border-dashed border-slate-700 bg-slate-900/60 text-slate-400 hover:border-slate-500 ${ring}`;
}

function statusPill(status: SlotStatus) {
  if (status === 'clinched') {
    return (
      <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-300">
        Hit
      </span>
    );
  }
  if (status === 'dead') {
    return (
      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-rose-300">
        Miss
      </span>
    );
  }
  return null;
}

export function PickEmStrip({
  stage,
  teams,
  ratings,
  modelMode,
  onModelModeChange,
  swissCard,
  swissStatuses,
  swissSim,
  onUpdateSwissCard,
  playoffCard,
  playoffStatuses,
  playoffSim,
  onUpdatePlayoffCard,
  isCustomized,
  onUseEnginePicks,
}: PickEmStripProps) {
  const [activeSlot, setActiveSlot] = useState<ActiveSlotTarget | null>(null);

  const handleSelectSwissTeam = (teamId: string) => {
    if (!activeSlot) return;
    const next30: [string | null, string | null] = [
      swissCard.threeZero[0] === teamId ? null : swissCard.threeZero[0],
      swissCard.threeZero[1] === teamId ? null : swissCard.threeZero[1],
    ];
    const nextAdv: [
      string | null,
      string | null,
      string | null,
      string | null,
      string | null,
      string | null,
    ] = [
      swissCard.advance[0] === teamId ? null : swissCard.advance[0],
      swissCard.advance[1] === teamId ? null : swissCard.advance[1],
      swissCard.advance[2] === teamId ? null : swissCard.advance[2],
      swissCard.advance[3] === teamId ? null : swissCard.advance[3],
      swissCard.advance[4] === teamId ? null : swissCard.advance[4],
      swissCard.advance[5] === teamId ? null : swissCard.advance[5],
    ];
    const next03: [string | null, string | null] = [
      swissCard.zeroThree[0] === teamId ? null : swissCard.zeroThree[0],
      swissCard.zeroThree[1] === teamId ? null : swissCard.zeroThree[1],
    ];

    if (activeSlot.kind === 'threeZero') {
      next30[activeSlot.index] = teamId;
    } else if (activeSlot.kind === 'advance') {
      nextAdv[activeSlot.index] = teamId;
    } else if (activeSlot.kind === 'zeroThree') {
      next03[activeSlot.index] = teamId;
    }

    onUpdateSwissCard({
      threeZero: next30,
      advance: nextAdv,
      zeroThree: next03,
    });
    setActiveSlot(null);
  };

  const handleSelectPlayoffTeam = (teamId: string) => {
    if (!activeSlot) return;
    const nextQF: [string | null, string | null, string | null, string | null] = [
      ...playoffCard.qfWinners,
    ];
    const nextSF: [string | null, string | null] = [...playoffCard.sfWinners];
    let nextChamp = playoffCard.champion;

    if (activeSlot.kind === 'qf') {
      nextQF[activeSlot.index] = teamId;
    } else if (activeSlot.kind === 'sf') {
      nextSF[activeSlot.index] = teamId;
    } else if (activeSlot.kind === 'gf') {
      nextChamp = teamId;
    }

    onUpdatePlayoffCard({
      qfWinners: nextQF,
      sfWinners: nextSF,
      champion: nextChamp,
    });
    setActiveSlot(null);
  };

  const eligibleTeams = stage.initialSeeds
    .map((id) => teams[id])
    .filter((t): t is Team => Boolean(t));

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/90 p-4 shadow-lg">
      {/* Top Header: Title, Card Source Indicator, Model Toggle & Pass Odds */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-sm font-bold tracking-wide text-slate-100 uppercase">
            {stage.name} Pick&apos;Em
          </h2>

          {isCustomized ? (
            <>
              <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                Custom Card
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveSlot(null);
                  onUseEnginePicks();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/70 bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-200 shadow-sm transition hover:bg-sky-500/25"
              >
                <span>↺</span>
                <span>Use Engine Optimal</span>
              </button>
            </>
          ) : (
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
              Engine Optimal
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Model Toggle */}
          <div
            className="inline-flex rounded-lg border border-slate-700/80 bg-slate-950 p-0.5"
            role="group"
            aria-label="Prediction Model"
          >
            <button
              type="button"
              onClick={() => onModelModeChange('live')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                modelMode === 'live'
                  ? 'bg-sky-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Live Major Form
            </button>
            <button
              type="button"
              onClick={() => onModelModeChange('pre-major')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                modelMode === 'pre-major'
                  ? 'bg-sky-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Pre-Major VRS
            </button>
          </div>

          {/* Pass Odds Readout */}
          {stage.type === 'swiss' ? (
            <div className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-950/90 px-3 py-1.5">
              <div>
                <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  Pass Odds (5+ Hits)
                </div>
                <div className="font-mono text-base font-bold text-emerald-400">
                  {pct(swissSim?.cardPassProb)}
                </div>
              </div>
              {swissStatuses && (
                <div className="border-l border-slate-800 pl-3 text-xs">
                  <div className="font-mono font-semibold text-emerald-300">
                    {swissStatuses.clinchedCount} Hit
                  </div>
                  <div className="font-mono text-slate-400">
                    {swissStatuses.deadCount} Miss
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center divide-x divide-slate-800 rounded-lg border border-slate-800 bg-slate-950/90 py-1.5">
              <div className="px-3">
                <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  QF (2/4)
                </div>
                <div className="font-mono text-sm font-bold text-sky-300">
                  {pct(playoffSim?.qfPassProb)}
                </div>
              </div>
              <div className="px-3">
                <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  SF (1/2)
                </div>
                <div className="font-mono text-sm font-bold text-indigo-300">
                  {pct(playoffSim?.sfPassProb)}
                </div>
              </div>
              <div className="px-3">
                <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  Champion
                </div>
                <div className="font-mono text-sm font-bold text-amber-300">
                  {pct(playoffSim?.gfPassProb)}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Slots Grid */}
      {stage.type === 'swiss' ? (
        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
          {/* 3-0 Bucket (2 slots) */}
          <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5 lg:col-span-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-400">3-0 UNDEFEATED</span>
              <span className="text-[11px] text-slate-500">2 picks</span>
            </div>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
              {([0, 1] as const).map((idx) => {
                const teamId = swissCard.threeZero[idx];
                const status = swissStatuses?.threeZero[idx] ?? (teamId ? 'alive' : 'empty');
                const isSelected =
                  activeSlot?.kind === 'threeZero' && activeSlot.index === idx;
                const prob = teamId ? swissSim?.teamOdds[teamId]?.p30 : undefined;

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      setActiveSlot(
                        isSelected
                          ? null
                          : { kind: 'threeZero', index: idx, label: `3-0 Slot #${idx + 1}` },
                      )
                    }
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition ${slotStyle(
                      status,
                      isSelected,
                    )}`}
                  >
                    <TeamBadge
                      team={teamId ? teams[teamId] : null}
                      placeholder="Pick 3-0"
                      compact
                      formDelta={
                        modelMode === 'live' && teamId
                          ? ratings[teamId]?.formDelta
                          : undefined
                      }
                    />
                    <span className="flex shrink-0 items-center gap-1.5">
                      {statusPill(status)}
                      {prob !== undefined && (
                        <span className="font-mono text-[11px] text-slate-400">
                          {pct(prob)}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Advance 3-1 / 3-2 Bucket (6 slots) */}
          <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5 lg:col-span-6">
            <div className="mb-2 flex items-center justify-between">
              <span
                className="text-xs font-bold text-sky-400"
                title="Scores in CS2 Pick'Em when the team advances at 3-1 or 3-2 (3-0 finishes count only in the 3-0 bucket)"
              >
                ADVANCE (3-1 / 3-2)
              </span>
              <span className="text-[11px] text-slate-500">6 picks</span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {([0, 1, 2, 3, 4, 5] as const).map((idx) => {
                const teamId = swissCard.advance[idx];
                const status = swissStatuses?.advance[idx] ?? (teamId ? 'alive' : 'empty');
                const isSelected =
                  activeSlot?.kind === 'advance' && activeSlot.index === idx;
                const prob = teamId ? swissSim?.teamOdds[teamId]?.pAdvance : undefined;

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      setActiveSlot(
                        isSelected
                          ? null
                          : {
                              kind: 'advance',
                              index: idx,
                              label: `Advance Slot #${idx + 1}`,
                            },
                      )
                    }
                    className={`flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs transition ${slotStyle(
                      status,
                      isSelected,
                    )}`}
                  >
                    <TeamBadge
                      team={teamId ? teams[teamId] : null}
                      placeholder="Pick Adv"
                      compact
                    />
                    <span className="flex shrink-0 items-center gap-1">
                      {statusPill(status)}
                      {prob !== undefined && (
                        <span className="font-mono text-[11px] text-slate-400">
                          {pct(prob)}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 0-3 Bucket (2 slots) */}
          <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5 lg:col-span-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-rose-400">0-3 ELIMINATED</span>
              <span className="text-[11px] text-slate-500">2 picks</span>
            </div>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
              {([0, 1] as const).map((idx) => {
                const teamId = swissCard.zeroThree[idx];
                const status = swissStatuses?.zeroThree[idx] ?? (teamId ? 'alive' : 'empty');
                const isSelected =
                  activeSlot?.kind === 'zeroThree' && activeSlot.index === idx;
                const prob = teamId ? swissSim?.teamOdds[teamId]?.p03 : undefined;

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      setActiveSlot(
                        isSelected
                          ? null
                          : { kind: 'zeroThree', index: idx, label: `0-3 Slot #${idx + 1}` },
                      )
                    }
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition ${slotStyle(
                      status,
                      isSelected,
                    )}`}
                  >
                    <TeamBadge
                      team={teamId ? teams[teamId] : null}
                      placeholder="Pick 0-3"
                      compact
                    />
                    <span className="flex shrink-0 items-center gap-1.5">
                      {statusPill(status)}
                      {prob !== undefined && (
                        <span className="font-mono text-[11px] text-slate-400">
                          {pct(prob)}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Playoff Pick'Em Slots */
        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Quarterfinal Winners */}
          <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5 lg:col-span-6">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-sky-400">QUARTERFINALS</span>
              <span className="text-[11px] text-slate-500">Need 2+ of 4</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {([0, 1, 2, 3] as const).map((idx) => {
                const teamId = playoffCard.qfWinners[idx];
                const status = playoffStatuses?.qf[idx] ?? (teamId ? 'alive' : 'empty');
                const isSelected = activeSlot?.kind === 'qf' && activeSlot.index === idx;
                const prob = teamId ? playoffSim?.teamOdds[teamId]?.makeSF : undefined;

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      setActiveSlot(
                        isSelected ? null : { kind: 'qf', index: idx, label: `QF${idx + 1} Winner` },
                      )
                    }
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition ${slotStyle(
                      status,
                      isSelected,
                    )}`}
                  >
                    <TeamBadge
                      team={teamId ? teams[teamId] : null}
                      placeholder={`QF${idx + 1}`}
                      compact
                    />
                    <span className="flex shrink-0 items-center gap-1">
                      {statusPill(status)}
                      {prob !== undefined && (
                        <span className="font-mono text-[11px] text-slate-400">
                          {pct(prob)}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Semifinal Winners */}
          <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5 lg:col-span-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-indigo-400">FINALISTS</span>
              <span className="text-[11px] text-slate-500">Need 1+ of 2</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {([0, 1] as const).map((idx) => {
                const teamId = playoffCard.sfWinners[idx];
                const status = playoffStatuses?.sf[idx] ?? (teamId ? 'alive' : 'empty');
                const isSelected = activeSlot?.kind === 'sf' && activeSlot.index === idx;
                const prob = teamId ? playoffSim?.teamOdds[teamId]?.makeGF : undefined;

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      setActiveSlot(
                        isSelected ? null : { kind: 'sf', index: idx, label: `SF${idx + 1} Winner` },
                      )
                    }
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition ${slotStyle(
                      status,
                      isSelected,
                    )}`}
                  >
                    <TeamBadge
                      team={teamId ? teams[teamId] : null}
                      placeholder={`SF${idx + 1}`}
                      compact
                    />
                    <span className="flex shrink-0 items-center gap-1">
                      {statusPill(status)}
                      {prob !== undefined && (
                        <span className="font-mono text-[11px] text-slate-400">
                          {pct(prob)}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Champion */}
          <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5 lg:col-span-2">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-amber-400">CHAMPION</span>
            </div>
            {(() => {
              const teamId = playoffCard.champion;
              const status = playoffStatuses?.champion ?? (teamId ? 'alive' : 'empty');
              const isSelected = activeSlot?.kind === 'gf';
              const prob = teamId ? playoffSim?.teamOdds[teamId]?.champion : undefined;

              return (
                <button
                  type="button"
                  onClick={() =>
                    setActiveSlot(
                      isSelected ? null : { kind: 'gf', index: 0, label: 'Major Champion' },
                    )
                  }
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition ${slotStyle(
                    status,
                    isSelected,
                  )}`}
                >
                  <TeamBadge
                    team={teamId ? teams[teamId] : null}
                    placeholder="Winner"
                    compact
                  />
                  <span className="flex shrink-0 items-center gap-1">
                    {statusPill(status)}
                    {prob !== undefined && (
                      <span className="font-mono text-[11px] text-slate-400">
                        {pct(prob)}
                      </span>
                    )}
                  </span>
                </button>
              );
            })()}
          </div>
        </div>
      )}

      {/* Inline Team Swap Drawer when a slot is clicked */}
      {activeSlot && (
        <div className="mt-3 rounded-lg border border-sky-500/40 bg-slate-950 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-sky-300">
              Select team for {activeSlot.label}
            </span>
            <button
              type="button"
              onClick={() => setActiveSlot(null)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-8">
            {eligibleTeams
              .slice()
              .sort((a, b) => {
                if (stage.type === 'swiss' && swissSim) {
                  const oA = swissSim.teamOdds[a.id];
                  const oB = swissSim.teamOdds[b.id];
                  if (activeSlot.kind === 'threeZero') return (oB?.p30 ?? 0) - (oA?.p30 ?? 0);
                  if (activeSlot.kind === 'zeroThree') return (oB?.p03 ?? 0) - (oA?.p03 ?? 0);
                  return (oB?.pAdvance ?? 0) - (oA?.pAdvance ?? 0);
                }
                if (playoffSim) {
                  const oA = playoffSim.teamOdds[a.id];
                  const oB = playoffSim.teamOdds[b.id];
                  if (activeSlot.kind === 'qf') return (oB?.makeSF ?? 0) - (oA?.makeSF ?? 0);
                  if (activeSlot.kind === 'sf') return (oB?.makeGF ?? 0) - (oA?.makeGF ?? 0);
                  return (oB?.champion ?? 0) - (oA?.champion ?? 0);
                }
                return 0;
              })
              .map((team) => {
                let slotProb: number | undefined;
                if (stage.type === 'swiss' && swissSim) {
                  const o = swissSim.teamOdds[team.id];
                  if (activeSlot.kind === 'threeZero') slotProb = o?.p30;
                  else if (activeSlot.kind === 'zeroThree') slotProb = o?.p03;
                  else slotProb = o?.pAdvance;
                } else if (playoffSim) {
                  const o = playoffSim.teamOdds[team.id];
                  if (activeSlot.kind === 'qf') slotProb = o?.makeSF;
                  else if (activeSlot.kind === 'sf') slotProb = o?.makeGF;
                  else slotProb = o?.champion;
                }

                return (
                  <button
                    key={team.id}
                    type="button"
                    onClick={() =>
                      stage.type === 'swiss'
                        ? handleSelectSwissTeam(team.id)
                        : handleSelectPlayoffTeam(team.id)
                    }
                    className="flex items-center justify-between gap-1.5 rounded-md border border-slate-800 bg-slate-900 px-2 py-1.5 text-left text-xs hover:border-sky-500/60 hover:bg-slate-800"
                  >
                    <TeamBadge team={team} compact />
                    <span className="font-mono text-[11px] text-slate-400">
                      {pct(slotProb)}
                    </span>
                  </button>
                );
              })}
          </div>
        </div>
      )}
    </section>
  );
}