import type { TeamSwissOdds } from '../engine/montecarlo';
import type { TeamProfile } from '../engine/types';
import { TeamBadge } from './TeamBadge';

interface OddsAndGutPanelProps {
  teams: TeamProfile[];
  odds: Record<string, TeamSwissOdds> | null;
  activeModel: 'fundamental' | 'market';
  onChangeFormOffset: (teamId: string, formOffset: number) => void;
  onResetGutChecks: () => void;
}

export function OddsAndGutPanel({
  teams,
  odds,
  activeModel,
  onChangeFormOffset,
  onResetGutChecks,
}: OddsAndGutPanelProps) {
  const sortedTeams = [...teams].sort((a, b) => {
    if (!odds) return a.initialSeed - b.initialSeed;
    const qa = odds[a.id]?.qualify ?? 0;
    const qb = odds[b.id]?.qualify ?? 0;
    if (Math.abs(qb - qa) > 1e-4) return qb - qa;
    return (odds[b.id]?.threeZero ?? 0) - (odds[a.id]?.threeZero ?? 0);
  });

  const anyGutModified = teams.some((t) => (t.formOffset ?? 0) !== 0);

  return (
    <section className="rounded-xl border border-zinc-800/90 bg-[#0d1117]/95 p-4 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
        <div>
          <h2 className="font-mono text-sm font-bold tracking-wider text-zinc-100 uppercase">
            Swiss Probabilities &amp; Gut-Check Overrides
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Model: <span className="font-mono text-amber-300 uppercase">{activeModel}</span> ·
            Adjust Elo offset sliders to test hot streaks or roster issues.
          </p>
        </div>

        {anyGutModified && (
          <button
            type="button"
            onClick={onResetGutChecks}
            className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 transition cursor-pointer"
          >
            RESET SLIDERS
          </button>
        )}
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full border-collapse text-left font-mono text-xs tabular-nums">
          <thead>
            <tr className="border-b border-zinc-800 text-[10px] tracking-wider text-zinc-400 uppercase">
              <th className="py-2 pr-2">Team</th>
              <th className="py-2 px-2 text-right">Rating</th>
              <th className="py-2 px-2 text-right text-emerald-400">3-0</th>
              <th className="py-2 px-2 text-right text-amber-300">Adv (3-1/2)</th>
              <th className="py-2 px-2 text-right text-zinc-200">Qualify</th>
              <th className="py-2 px-2 text-right text-rose-400">0-3</th>
              <th className="py-2 pl-3 w-36">Gut (+/- Elo)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/60">
            {sortedTeams.map((team) => {
              const tOdds = odds?.[team.id];
              const baseRating =
                activeModel === 'fundamental' ? team.fundamentalRating : team.marketRating;
              const gut = team.formOffset ?? 0;

              return (
                <tr key={team.id} className="hover:bg-zinc-900/50 transition">
                  <td className="py-2 pr-2">
                    <TeamBadge team={team} size="sm" showSeed />
                  </td>
                  <td className="py-2 px-2 text-right text-zinc-300">
                    {baseRating + gut}
                  </td>
                  <td className="py-2 px-2 text-right text-emerald-400">
                    {tOdds ? `${(tOdds.threeZero * 100).toFixed(1)}%` : '--'}
                  </td>
                  <td className="py-2 px-2 text-right text-amber-300">
                    {tOdds ? `${(tOdds.advance * 100).toFixed(1)}%` : '--'}
                  </td>
                  <td className="py-2 px-2 text-right font-bold text-zinc-100">
                    {tOdds ? `${(tOdds.qualify * 100).toFixed(1)}%` : '--'}
                  </td>
                  <td className="py-2 px-2 text-right text-rose-400">
                    {tOdds ? `${(tOdds.zeroThree * 100).toFixed(1)}%` : '--'}
                  </td>
                  <td className="py-2 pl-3">
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={-100}
                        max={100}
                        step={10}
                        value={gut}
                        onChange={(e) => onChangeFormOffset(team.id, Number(e.target.value))}
                        className="h-1.5 w-20 accent-amber-400 cursor-pointer"
                        aria-label={`Gut check Elo offset for ${team.name}`}
                      />
                      <span
                        className={`w-10 text-right text-[11px] ${
                          gut > 0
                            ? 'text-emerald-400'
                            : gut < 0
                              ? 'text-rose-400'
                              : 'text-zinc-500'
                        }`}
                      >
                        {gut > 0 ? `+${gut}` : gut}
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}