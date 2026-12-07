import { useState } from 'react';
import { seriesWinProbability, type TeamRating } from '../engine/ratings';
import type { SwissTeamOdds } from '../engine/simulator';
import type { SwissBracketState, SwissTeamStanding } from '../engine/swiss';
import type {
  MapPoolDataset,
  ModelMode,
  StageConfig,
  Team,
  TournamentMatch,
} from '../types/tournament';
import { TeamBadge } from './TeamBadge';

interface SwissGridProps {
  stage: StageConfig;
  bracket: SwissBracketState;
  teams: Record<string, Team>;
  ratings: Record<string, TeamRating>;
  mapPools: MapPoolDataset | null;
  conditionalOdds: Record<string, SwissTeamOdds> | null;
  modelMode: ModelMode;
  hasUserMatchPicks: boolean;
  onPickMatchWinner: (matchId: string, winnerId: string) => void;
  onClearUserPicks: () => void;
  onApplyBracketToCard: () => void;
}

interface PoolMeta {
  title: string;
  tag?: string;
  headerClass: string;
  order: number;
}

const POOL_META: Record<string, PoolMeta> = {
  '2-0': {
    title: '2-0',
    tag: 'Advance',
    headerClass: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
    order: 1,
  },
  '1-0': {
    title: '1-0',
    headerClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    order: 2,
  },
  '2-1': {
    title: '2-1',
    tag: 'Advance',
    headerClass: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
    order: 3,
  },
  '1-1': {
    title: '1-1',
    headerClass: 'border-slate-700 bg-slate-800/70 text-slate-300',
    order: 4,
  },
  '2-2': {
    title: '2-2',
    tag: 'Deciders',
    headerClass: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
    order: 5,
  },
  '0-1': {
    title: '0-1',
    headerClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
    order: 6,
  },
  '1-2': {
    title: '1-2',
    tag: 'Elim',
    headerClass: 'border-rose-500/35 bg-rose-500/10 text-rose-300',
    order: 7,
  },
  '0-2': {
    title: '0-2',
    tag: 'Elim',
    headerClass: 'border-rose-500/35 bg-rose-500/10 text-rose-300',
    order: 8,
  },
};

function getPoolMeta(bucket: string): PoolMeta {
  return (
    POOL_META[bucket] ?? {
      title: bucket,
      headerClass: 'border-slate-700 bg-slate-800/70 text-slate-300',
      order: 99,
    }
  );
}

function groupMatchesByPool(
  matches: TournamentMatch[],
): Array<{ bucket: string; meta: PoolMeta; matches: TournamentMatch[] }> {
  const map = new Map<string, TournamentMatch[]>();
  for (const match of matches) {
    const key = match.bucket || '0-0';
    const list = map.get(key);
    if (list) list.push(match);
    else map.set(key, [match]);
  }

  return Array.from(map.entries())
    .map(([bucket, list]) => ({
      bucket,
      meta: getPoolMeta(bucket),
      matches: list,
    }))
    .sort((a, b) => a.meta.order - b.meta.order);
}

function pct(value: number | undefined): string {
  if (value === undefined || Number.isNaN(value)) return '—';
  return `${Math.round(value * 100)}%`;
}

function outcomeBadge(standing: SwissTeamStanding) {
  if (standing.finalBucket === '3-0') {
    return (
      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-300">
        3-0
      </span>
    );
  }
  if (standing.finalBucket === '3-1' || standing.finalBucket === '3-2') {
    return (
      <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[11px] font-bold text-sky-300">
        {standing.finalBucket}
      </span>
    );
  }
  if (standing.finalBucket === '0-3') {
    return (
      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[11px] font-bold text-rose-300">
        0-3
      </span>
    );
  }
  if (standing.finalBucket) {
    return (
      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-400">
        {standing.finalBucket}
      </span>
    );
  }
  return (
    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
      {standing.wins}-{standing.losses}
    </span>
  );
}

export function SwissGrid({
  stage,
  bracket,
  teams,
  ratings,
  mapPools,
  conditionalOdds,
  modelMode,
  hasUserMatchPicks,
  onPickMatchWinner,
  onClearUserPicks,
  onApplyBracketToCard,
}: SwissGridProps) {
  const [mobileTab, setMobileTab] = useState<'r1' | 'r2' | 'r3' | 'r4' | 'r5' | 'final'>('r1');

  const renderMatchCard = (match: TournamentMatch) => {
    const teamA = match.teamAId ? teams[match.teamAId] : null;
    const teamB = match.teamBId ? teams[match.teamBId] : null;
    const rA = match.teamAId ? ratings[match.teamAId]?.activeRating ?? 1600 : 1600;
    const rB = match.teamBId ? ratings[match.teamBId]?.activeRating ?? 1600 : 1600;

    const seedA = match.teamAId ? bracket.standings[match.teamAId]?.initialSeed ?? 99 : 99;
    const seedB = match.teamBId ? bracket.standings[match.teamBId]?.initialSeed ?? 99 : 99;
    const pred = seriesWinProbability(
      match.teamAId,
      match.teamBId,
      rA,
      rB,
      match.format,
      modelMode,
      mapPools,
      seedA <= seedB,
    );

    const pA = pred.winProbA;
    const pB = 1 - pA;
    const vetoTooltip = pred.usedVeto
      ? `Predicted veto: ${pred.maps.join(' · ')}`
      : undefined;

    const aWon = match.winnerId !== null && match.winnerId === match.teamAId;
    const bWon = match.winnerId !== null && match.winnerId === match.teamBId;

    return (
      <div
        key={match.id}
        className={`rounded-lg border p-2 text-xs transition ${
          match.locked
            ? 'border-slate-800 bg-slate-950/80'
            : 'border-slate-700/80 bg-slate-900/95 shadow-sm'
        }`}
      >
        <div className="mb-1.5 flex items-center justify-between text-[10px]">
          <span className="font-mono font-semibold text-slate-500" title={vetoTooltip}>
            {match.format}
          </span>
          {match.locked && (
            <span
              className="inline-flex items-center gap-0.5 rounded bg-slate-800 px-1 py-0.5 font-mono text-[9px] font-semibold text-slate-300"
              title="Official completed result"
            >
              <svg className="h-2.5 w-2.5" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M10 2a4 4 0 00-4 4v2H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-1V6a4 4 0 00-4-4zm2 6V6a2 2 0 10-4 0v2h4z"
                  clipRule="evenodd"
                />
              </svg>
              FINAL
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={match.locked || !match.teamAId}
          onClick={() => match.teamAId && onPickMatchWinner(match.id, match.teamAId)}
          className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left transition ${
            aWon
              ? 'bg-emerald-500/20 font-bold text-emerald-200 ring-1 ring-emerald-500/50'
              : bWon
                ? 'opacity-50'
                : match.locked
                  ? ''
                  : 'hover:bg-slate-800'
          }`}
        >
          <TeamBadge
            team={teamA}
            compact
            formDelta={
              modelMode === 'live' && match.teamAId
                ? ratings[match.teamAId]?.formDelta
                : undefined
            }
          />
          <span className="font-mono text-[11px] font-semibold text-slate-300" title={vetoTooltip}>
            {match.locked && match.scoreA !== null ? match.scoreA : `${Math.round(pA * 100)}%`}
          </span>
        </button>

        <button
          type="button"
          disabled={match.locked || !match.teamBId}
          onClick={() => match.teamBId && onPickMatchWinner(match.id, match.teamBId)}
          className={`mt-1 flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left transition ${
            bWon
              ? 'bg-emerald-500/20 font-bold text-emerald-200 ring-1 ring-emerald-500/50'
              : aWon
                ? 'opacity-50'
                : match.locked
                  ? ''
                  : 'hover:bg-slate-800'
          }`}
        >
          <TeamBadge
            team={teamB}
            compact
            formDelta={
              modelMode === 'live' && match.teamBId
                ? ratings[match.teamBId]?.formDelta
                : undefined
            }
          />
          <span className="font-mono text-[11px] font-semibold text-slate-300" title={vetoTooltip}>
            {match.locked && match.scoreB !== null ? match.scoreB : `${Math.round(pB * 100)}%`}
          </span>
        </button>
      </div>
    );
  };

  const renderRoundMatches = (roundNum: number, matches: TournamentMatch[]) => {
    if (roundNum === 1) {
      return <div className="space-y-2">{matches.map(renderMatchCard)}</div>;
    }

    const groups = groupMatchesByPool(matches);
    return (
      <div className="space-y-3">
        {groups.map((group) => (
          <div key={group.bucket} className="space-y-2">
            <div
              className={`flex items-center justify-between rounded-md border px-2 py-1 font-mono text-[10px] font-bold tracking-wider uppercase ${group.meta.headerClass}`}
            >
              <span>{group.meta.title}</span>
              {group.meta.tag && <span className="opacity-80">{group.meta.tag}</span>}
            </div>
            <div className="space-y-2">{group.matches.map(renderMatchCard)}</div>
          </div>
        ))}
      </div>
    );
  };

  const renderStandingsColumn = () => (
    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
      <div className="mb-2 flex items-center justify-between text-[10px] font-bold tracking-wider text-slate-400 uppercase">
        <span>Team / Record</span>
        <span>3-0 · Adv · 0-3</span>
      </div>
      <div className="space-y-1">
        {bracket.rankedStandings.map((s) => {
          const team = teams[s.teamId];
          const odds = conditionalOdds?.[s.teamId];
          return (
            <div
              key={s.teamId}
              className="flex items-center justify-between gap-2 rounded-md border border-slate-800/80 bg-slate-900/80 px-2 py-1.5 text-xs"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {outcomeBadge(s)}
                <TeamBadge team={team} compact />
              </div>
              <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px]">
                <span className="text-emerald-300" title="3-0 probability">
                  {pct(odds?.p30)}
                </span>
                <span className="text-slate-600">/</span>
                <span className="text-sky-300" title="3-1 or 3-2 Advance probability">
                  {pct(odds?.pAdvance)}
                </span>
                <span className="text-slate-600">/</span>
                <span className="text-rose-300" title="0-3 probability">
                  {pct(odds?.p03)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-100">{stage.name} Bracket</h3>

        <div className="flex flex-wrap items-center gap-2">
          {hasUserMatchPicks && (
            <>
              <button
                type="button"
                onClick={onClearUserPicks}
                className="rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Clear Bracket Picks
              </button>
              <button
                type="button"
                onClick={onApplyBracketToCard}
                className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                Apply to Pick&apos;Em Card
              </button>
            </>
          )}
        </div>
      </div>

      <div className="mb-3 flex gap-1 overflow-x-auto md:hidden">
        {(['r1', 'r2', 'r3', 'r4', 'r5', 'final'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setMobileTab(tab)}
            className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold uppercase ${
              mobileTab === tab
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            {tab === 'final' ? 'Result' : tab}
          </button>
        ))}
      </div>

      <div className="md:hidden">
        {mobileTab === 'final' ? (
          renderStandingsColumn()
        ) : (
          (() => {
            const roundNum = Number(mobileTab.replace('r', ''));
            const roundView = bracket.rounds.find((r) => r.round === roundNum);
            if (!roundView || roundView.matches.length === 0) {
              return (
                <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                  Complete earlier rounds to pair Round {roundNum}.
                </div>
              );
            }
            return renderRoundMatches(roundNum, roundView.matches);
          })()
        )}
      </div>

      <div className="hidden gap-3 md:grid md:grid-cols-6">
        {bracket.rounds.map((roundView) => (
          <div key={roundView.round} className="flex flex-col">
            <div className="mb-2 flex items-center justify-between border-b border-slate-800 pb-1.5">
              <span className="text-xs font-bold tracking-wider text-slate-300 uppercase">
                Round {roundView.round}
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                {roundView.matches.length > 0 ? `${roundView.matches.length}M` : 'Pending'}
              </span>
            </div>

            {roundView.matches.length === 0 ? (
              <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-slate-800/90 bg-slate-950/40 p-4 text-center text-[11px] text-slate-500">
                Finish Round {roundView.round - 1} to pair
              </div>
            ) : (
              renderRoundMatches(roundView.round, roundView.matches)
            )}
          </div>
        ))}

        <div className="flex flex-col">
          <div className="mb-2 flex items-center justify-between border-b border-slate-800 pb-1.5">
            <span className="text-xs font-bold tracking-wider text-slate-300 uppercase">
              Standings
            </span>
            <span className="font-mono text-[10px] text-slate-500">16 Teams</span>
          </div>
          {renderStandingsColumn()}
        </div>
      </div>
    </section>
  );
}