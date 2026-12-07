import { matchWinProbability, type TeamRating } from '../engine/ratings';
import type { PlayoffTeamOdds } from '../engine/simulator';
import type { ModelMode, Team, TournamentMatch } from '../types/tournament';
import { TeamBadge } from './TeamBadge';

interface PlayoffBracketProps {
  matches: TournamentMatch[];
  teams: Record<string, Team>;
  ratings: Record<string, TeamRating>;
  teamOdds: Record<string, PlayoffTeamOdds> | null;
  modelMode: ModelMode;
  hasUserPicks: boolean;
  onPickMatchWinner: (matchId: string, winnerId: string) => void;
  onClearUserPicks: () => void;
  onApplyBracketToCard: () => void;
}

function pct(value: number | undefined): string {
  if (value === undefined || Number.isNaN(value)) return '—';
  return `${Math.round(value * 100)}%`;
}

export function PlayoffBracket({
  matches,
  teams,
  ratings,
  teamOdds,
  modelMode,
  hasUserPicks,
  onPickMatchWinner,
  onClearUserPicks,
  onApplyBracketToCard,
}: PlayoffBracketProps) {
  const qfMatches = matches.filter((m) => m.round === 1);
  const sfMatches = matches.filter((m) => m.round === 2);
  const gfMatches = matches.filter((m) => m.round === 3);

  const renderMatch = (match: TournamentMatch) => {
    const teamA = match.teamAId ? teams[match.teamAId] : null;
    const teamB = match.teamBId ? teams[match.teamBId] : null;
    const bothReady = Boolean(match.teamAId && match.teamBId);

    const rA = match.teamAId ? ratings[match.teamAId]?.activeRating ?? 1600 : 1600;
    const rB = match.teamBId ? ratings[match.teamBId]?.activeRating ?? 1600 : 1600;
    const pA = bothReady ? matchWinProbability(rA, rB, match.format) : 0.5;
    const pB = 1 - pA;

    const aWon = match.winnerId !== null && match.winnerId === match.teamAId;
    const bWon = match.winnerId !== null && match.winnerId === match.teamBId;

    return (
      <div
        key={match.id}
        className={`rounded-xl border p-3 ${
          match.locked
            ? 'border-slate-800 bg-slate-950/90'
            : 'border-slate-700/80 bg-slate-900 shadow-md'
        }`}
      >
        <div className="mb-2 flex items-center justify-between text-[11px]">
          <span className="font-mono font-bold text-slate-400">{match.bucket}</span>
          <span className="flex items-center gap-1.5 font-mono text-slate-400">
            <span>{match.format}</span>
            {match.locked && (
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                FINAL
              </span>
            )}
          </span>
        </div>

        {/* Team A */}
        <button
          type="button"
          disabled={match.locked || !bothReady}
          onClick={() => match.teamAId && onPickMatchWinner(match.id, match.teamAId)}
          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
            aWon
              ? 'bg-emerald-500/20 font-bold text-emerald-200 ring-1 ring-emerald-500/50'
              : bWon
                ? 'opacity-50'
                : bothReady && !match.locked
                  ? 'hover:bg-slate-800'
                  : 'cursor-default'
          }`}
        >
          <TeamBadge
            team={teamA}
            placeholder="Winner TBD"
            showFullName
            formDelta={
              modelMode === 'live' && match.teamAId
                ? ratings[match.teamAId]?.formDelta
                : undefined
            }
          />
          <span className="font-mono text-xs font-semibold text-slate-300">
            {match.locked && match.scoreA !== null
              ? match.scoreA
              : bothReady
                ? `${Math.round(pA * 100)}%`
                : '—'}
          </span>
        </button>

        {/* Team B */}
        <button
          type="button"
          disabled={match.locked || !bothReady}
          onClick={() => match.teamBId && onPickMatchWinner(match.id, match.teamBId)}
          className={`mt-1.5 flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
            bWon
              ? 'bg-emerald-500/20 font-bold text-emerald-200 ring-1 ring-emerald-500/50'
              : aWon
                ? 'opacity-50'
                : bothReady && !match.locked
                  ? 'hover:bg-slate-800'
                  : 'cursor-default'
          }`}
        >
          <TeamBadge
            team={teamB}
            placeholder="Winner TBD"
            showFullName
            formDelta={
              modelMode === 'live' && match.teamBId
                ? ratings[match.teamBId]?.formDelta
                : undefined
            }
          />
          <span className="font-mono text-xs font-semibold text-slate-300">
            {match.locked && match.scoreB !== null
              ? match.scoreB
              : bothReady
                ? `${Math.round(pB * 100)}%`
                : '—'}
          </span>
        </button>
      </div>
    );
  };

  return (
    <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-100">
            Championship Bracket Simulator
          </h3>
          <p className="text-xs text-slate-400">
            Click winners through Quarterfinals, Semifinals, and the BO5 Grand Final.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasUserPicks && (
            <>
              <button
                type="button"
                onClick={onClearUserPicks}
                className="rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Clear My Bracket Picks
              </button>
              <button
                type="button"
                onClick={onApplyBracketToCard}
                className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                Apply Bracket to My Pick&apos;Em
              </button>
            </>
          )}
        </div>
      </div>

      {/* 3-Round Playoff Tree */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Quarterfinals */}
        <div className="space-y-3">
          <div className="border-b border-slate-800 pb-1.5 text-xs font-bold tracking-wider text-slate-300 uppercase">
            Quarterfinals (BO3)
          </div>
          {qfMatches.map(renderMatch)}
        </div>

        {/* Semifinals */}
        <div className="flex flex-col justify-around space-y-3">
          <div className="border-b border-slate-800 pb-1.5 text-xs font-bold tracking-wider text-slate-300 uppercase">
            Semifinals (BO3)
          </div>
          <div className="flex flex-1 flex-col justify-around gap-4">
            {sfMatches.map(renderMatch)}
          </div>
        </div>

        {/* Grand Final + Title Odds */}
        <div className="flex flex-col justify-between space-y-4">
          <div>
            <div className="mb-3 border-b border-slate-800 pb-1.5 text-xs font-bold tracking-wider text-amber-400 uppercase">
              Grand Final (BO5)
            </div>
            {gfMatches.map(renderMatch)}
          </div>

          {teamOdds && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="mb-2 flex items-center justify-between text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                <span>Playoff Title Odds</span>
                <span>SF · GF · Win</span>
              </div>
              <div className="space-y-1.5">
                {Object.values(teamOdds)
                  .sort((a, b) => b.champion - a.champion)
                  .map((o) => (
                    <div
                      key={o.teamId}
                      className="flex items-center justify-between text-xs"
                    >
                      <TeamBadge team={teams[o.teamId]} compact />
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="text-slate-300">{pct(o.makeSF)}</span>
                        <span className="text-slate-600">/</span>
                        <span className="text-sky-300">{pct(o.makeGF)}</span>
                        <span className="text-slate-600">/</span>
                        <span className="font-bold text-amber-300">
                          {pct(o.champion)}
                        </span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}