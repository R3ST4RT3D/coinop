import type {
    PlayoffMatchId,
    PlayoffSimulationResult,
  } from '../engine/playoffs';
  import type { MatchFormat, TeamProfile } from '../engine/types';
  import { TeamBadge } from './TeamBadge';
  
  interface PlayoffBracketPanelProps {
    seededTeams: TeamProfile[];
    result: PlayoffSimulationResult | null;
    grandFinalFormat: MatchFormat;
    lockedWinners: Partial<Record<PlayoffMatchId, string>>;
    activeModel: 'fundamental' | 'market';
    isSolving: boolean;
    onChangeGrandFinalFormat: (format: MatchFormat) => void;
    onToggleLock: (matchId: PlayoffMatchId, teamId: string | undefined) => void;
    onClearLocks: () => void;
  }
  
  export function PlayoffBracketPanel({
    seededTeams,
    result,
    grandFinalFormat,
    lockedWinners,
    activeModel,
    isSolving,
    onChangeGrandFinalFormat,
    onToggleLock,
    onClearLocks,
  }: PlayoffBracketPanelProps) {
    const teamById = new Map(seededTeams.map((t) => [t.id, t]));
    const opt = result?.optimalPickEm;
    const lockCount = Object.keys(lockedWinners).length;
  
    // Resolve displayed matchups for SF and GF based on locked winners or optimal path
    const qf1Pair: [TeamProfile, TeamProfile] = [seededTeams[0], seededTeams[7]];
    const qf2Pair: [TeamProfile, TeamProfile] = [seededTeams[3], seededTeams[4]];
    const qf3Pair: [TeamProfile, TeamProfile] = [seededTeams[1], seededTeams[6]];
    const qf4Pair: [TeamProfile, TeamProfile] = [seededTeams[2], seededTeams[5]];
  
    const getTeam = (id: string | undefined) => (id ? teamById.get(id) : undefined);
  
    const sf1A = getTeam(lockedWinners.QF1 ?? opt?.card.qfWinners[0]);
    const sf1B = getTeam(lockedWinners.QF2 ?? opt?.card.qfWinners[1]);
    const sf2A = getTeam(lockedWinners.QF3 ?? opt?.card.qfWinners[2]);
    const sf2B = getTeam(lockedWinners.QF4 ?? opt?.card.qfWinners[3]);
    const gfA = getTeam(lockedWinners.SF1 ?? opt?.card.sfWinners[0]);
    const gfB = getTeam(lockedWinners.SF2 ?? opt?.card.sfWinners[1]);
  
    const renderMatchCard = (
      matchId: PlayoffMatchId,
      label: string,
      teamA: TeamProfile | undefined,
      teamB: TeamProfile | undefined,
      recommendedId?: string,
    ) => {
      const lockedId = lockedWinners[matchId];
  
      const renderRow = (team: TeamProfile | undefined) => {
        if (!team) {
          return (
            <div className="flex h-8 items-center rounded border border-dashed border-zinc-800 px-2 font-mono text-[11px] text-zinc-500">
              TBD
            </div>
          );
        }
        const isLocked = lockedId === team.id;
        const isRecommended = recommendedId === team.id;
  
        return (
          <button
            type="button"
            onClick={() => onToggleLock(matchId, isLocked ? undefined : team.id)}
            className={`flex w-full items-center justify-between gap-2 rounded border px-2 py-1.5 transition cursor-pointer ${
              isLocked
                ? 'border-emerald-400 bg-emerald-500/15 ring-1 ring-emerald-400/50'
                : lockedId
                  ? 'border-zinc-800/60 bg-zinc-950/40 opacity-45 hover:opacity-80'
                  : isRecommended
                    ? 'border-amber-500/40 bg-amber-500/10 hover:border-amber-400'
                    : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-600'
            }`}
          >
            <TeamBadge team={team} size="sm" />
            <span className="font-mono text-[10px] uppercase">
              {isLocked ? (
                <span className="font-bold text-emerald-300">LOCKED</span>
              ) : isRecommended ? (
                <span className="text-amber-300">PICK</span>
              ) : null}
            </span>
          </button>
        );
      };
  
      return (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2.5">
          <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-zinc-400 uppercase">
            <span>{label}</span>
            <span>{matchId}</span>
          </div>
          <div className="flex flex-col gap-1.5">
            {renderRow(teamA)}
            {renderRow(teamB)}
          </div>
        </div>
      );
    };
  
    const sortedOdds = result
      ? Object.values(result.teamOdds).sort((a, b) => b.winMajor - a.winMajor)
      : [];
  
    return (
      <div className="flex flex-col gap-4">
        {/* Top Telemetry + Controls */}
        <section className="rounded-xl border border-zinc-800/90 bg-[#0d1117]/95 p-4 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
                <h2 className="font-mono text-sm font-bold tracking-wider text-zinc-100 uppercase">
                  Stage 4 Playoffs — Exact 128-State Solver
                </h2>
                {isSolving && (
                  <span className="font-mono text-[11px] text-amber-300">[SOLVING...]</span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Seeded from top 8 Swiss qualifiers ({activeModel} model). Click any team in the
                bracket to lock a result.
              </p>
            </div>
  
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
                {(['bo3', 'bo5'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => onChangeGrandFinalFormat(fmt)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase transition cursor-pointer ${
                      grandFinalFormat === fmt
                        ? 'bg-cyan-400 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    GF {fmt}
                  </button>
                ))}
              </div>
  
              {lockCount > 0 && (
                <button
                  type="button"
                  onClick={onClearLocks}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-200 hover:border-zinc-500 cursor-pointer"
                >
                  CLEAR LOCKS ({lockCount})
                </button>
              )}
            </div>
          </div>
  
          {/* Optimal Diamond Coin Metrics */}
          {opt && (
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/20 p-2.5">
                <div className="font-mono text-[10px] tracking-wider text-cyan-300 uppercase">
                  Diamond Sweep (All 3)
                </div>
                <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-cyan-300">
                  {(opt.diamondSweepProb * 100).toFixed(1)}%
                </div>
                <div className="font-mono text-[10px] text-zinc-400">
                  Champ: <strong className="text-zinc-100">{opt.card.champion}</strong>
                </div>
              </div>
  
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5">
                <div className="font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
                  QF Challenge (&ge;2/4)
                </div>
                <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-emerald-400">
                  {(opt.qfPassProb * 100).toFixed(1)}%
                </div>
                <div className="font-mono text-[10px] text-zinc-500">
                  {opt.card.qfWinners.join(' · ')}
                </div>
              </div>
  
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5">
                <div className="font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
                  SF Challenge (&ge;1/2)
                </div>
                <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-amber-300">
                  {(opt.sfPassProb * 100).toFixed(1)}%
                </div>
                <div className="font-mono text-[10px] text-zinc-500">
                  {opt.card.sfWinners.join(' · ')}
                </div>
              </div>
  
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5">
                <div className="font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
                  Champion Hit Prob
                </div>
                <div className="mt-0.5 font-mono text-xl font-bold tabular-nums text-zinc-100">
                  {(opt.champPassProb * 100).toFixed(1)}%
                </div>
                <div className="font-mono text-[10px] text-zinc-500">
                  Exp. Challenges: {opt.expectedChallengesPassed.toFixed(2)} / 3
                </div>
              </div>
            </div>
          )}
  
          {/* 3-Column Interactive Bracket */}
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Quarterfinals */}
            <div className="flex flex-col gap-3">
              <div className="font-mono text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
                Quarterfinals (BO3)
              </div>
              {renderMatchCard('QF1', 'Seed 1 vs Seed 8', qf1Pair[0], qf1Pair[1], opt?.card.qfWinners[0])}
              {renderMatchCard('QF2', 'Seed 4 vs Seed 5', qf2Pair[0], qf2Pair[1], opt?.card.qfWinners[1])}
              {renderMatchCard('QF3', 'Seed 2 vs Seed 7', qf3Pair[0], qf3Pair[1], opt?.card.qfWinners[2])}
              {renderMatchCard('QF4', 'Seed 3 vs Seed 6', qf4Pair[0], qf4Pair[1], opt?.card.qfWinners[3])}
            </div>
  
            {/* Semifinals */}
            <div className="flex flex-col justify-around gap-3">
              <div className="font-mono text-[11px] font-bold tracking-wider text-zinc-400 uppercase">
                Semifinals (BO3)
              </div>
              {renderMatchCard('SF1', 'Top Half Final', sf1A, sf1B, opt?.card.sfWinners[0])}
              {renderMatchCard('SF2', 'Bottom Half Final', sf2A, sf2B, opt?.card.sfWinners[1])}
            </div>
  
            {/* Grand Final */}
            <div className="flex flex-col justify-center gap-3">
              <div className="font-mono text-[11px] font-bold tracking-wider text-amber-300 uppercase">
                Grand Final ({grandFinalFormat.toUpperCase()})
              </div>
              {renderMatchCard('GF', 'Major Championship', gfA, gfB, opt?.card.champion)}
            </div>
          </div>
        </section>
  
        {/* Playoff Odds Matrix */}
        <section className="rounded-xl border border-zinc-800/90 bg-[#0d1117]/95 p-4 shadow-xl">
          <h3 className="font-mono text-xs font-bold tracking-wider text-zinc-200 uppercase">
            Exact Championship &amp; Stage Odds
          </h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-zinc-800 text-[10px] tracking-wider text-zinc-400 uppercase">
                  <th className="py-2 pr-2">Playoff Seed</th>
                  <th className="py-2 px-2">Team</th>
                  <th className="py-2 px-2 text-right text-emerald-400">Make Semis</th>
                  <th className="py-2 px-2 text-right text-amber-300">Make Final</th>
                  <th className="py-2 pl-2 text-right text-cyan-300">Win Major</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {sortedOdds.map((row) => {
                  const team = teamById.get(row.teamId);
                  if (!team) return null;
                  return (
                    <tr key={row.teamId} className="hover:bg-zinc-900/50 transition">
                      <td className="py-2 pr-2 text-zinc-400">#{row.seed}</td>
                      <td className="py-2 px-2">
                        <TeamBadge team={team} size="sm" />
                      </td>
                      <td className="py-2 px-2 text-right text-emerald-400">
                        {(row.makeSemis * 100).toFixed(1)}%
                      </td>
                      <td className="py-2 px-2 text-right text-amber-300">
                        {(row.makeFinal * 100).toFixed(1)}%
                      </td>
                      <td className="py-2 pl-2 text-right font-bold text-cyan-300">
                        {(row.winMajor * 100).toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }