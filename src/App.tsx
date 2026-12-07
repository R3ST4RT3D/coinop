import { useEffect, useMemo, useState } from 'react';
import { PickEmStrip } from './components/PickEmStrip';
import { PlayoffBracket } from './components/PlayoffBracket';
import { SwissGrid } from './components/SwissGrid';
import { runPlayoffSimulation, runSwissSimulation } from './engine/client';
import { loadTournamentData, type LoadedTournament } from './engine/dataLoader';
import { computeTeamRatings } from './engine/ratings';
import type {
  PlayoffSimulationResult,
  SwissSimulationResult,
} from './engine/simulator';
import {
  buildPlayoffBracket,
  buildSwissBracket,
  evaluatePlayoffCardStatuses,
  evaluateSwissCardStatuses,
  swissBracketToPickEmCard,
} from './engine/swiss';
import type {
  ModelMode,
  PlayoffPickEmCard,
  StageId,
  SwissPickEmCard,
} from './types/tournament';

const STAGE_TABS: readonly StageId[] = ['stage1', 'stage2', 'stage3', 'playoffs'];
const STORAGE_KEY = 'coinop_v2_state_pgl_singapore_2026';

interface PersistedState {
  matchPicks: Record<StageId, Record<string, string>>;
  customSwissCards: Partial<Record<'stage1' | 'stage2' | 'stage3', SwissPickEmCard>>;
  customPlayoffCard: PlayoffPickEmCard | null;
}

const EMPTY_PERSISTED: PersistedState = {
  matchPicks: {
    stage1: {},
    stage2: {},
    stage3: {},
    playoffs: {},
  },
  customSwissCards: {},
  customPlayoffCard: null,
};

function loadPersistedState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_PERSISTED;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      matchPicks: {
        stage1: parsed.matchPicks?.stage1 ?? {},
        stage2: parsed.matchPicks?.stage2 ?? {},
        stage3: parsed.matchPicks?.stage3 ?? {},
        playoffs: parsed.matchPicks?.playoffs ?? {},
      },
      customSwissCards: parsed.customSwissCards ?? {},
      customPlayoffCard: parsed.customPlayoffCard ?? null,
    };
  } catch {
    return EMPTY_PERSISTED;
  }
}

export function App() {
  const [loaded, setLoaded] = useState<LoadedTournament | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeStageId, setActiveStageId] = useState<StageId>('playoffs');
  const [modelMode, setModelMode] = useState<ModelMode>('live');
  const [persisted, setPersisted] = useState<PersistedState>(loadPersistedState);

  const [realSwissSim, setRealSwissSim] = useState<SwissSimulationResult | null>(null);
  const [condSwissSim, setCondSwissSim] = useState<SwissSimulationResult | null>(null);
  const [playoffSim, setPlayoffSim] = useState<PlayoffSimulationResult | null>(null);

  useEffect(() => {
    let active = true;
    loadTournamentData('pgl-singapore-2026')
      .then((res) => {
        if (!active) return;
        setLoaded(res);
        const liveStage = STAGE_TABS.find(
          (id) => res.data.stages[id]?.status === 'active',
        );
        if (liveStage) setActiveStageId(liveStage);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load tournament data');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch {
      // Ignore storage quota errors
    }
  }, [persisted]);

  const tournament = loaded?.data ?? null;
  const mapPools = loaded?.mapPools ?? null;
  const hasMapPools = Boolean(mapPools && Object.keys(mapPools.teams).length > 0);

  const ratings = useMemo(() => {
    if (!tournament) return {};
    return computeTeamRatings(tournament, modelMode, activeStageId);
  }, [tournament, modelMode, activeStageId]);

  const stagePipeline = useMemo(() => {
    if (!tournament) return null;

    const s1 = buildSwissBracket(tournament.stages.stage1, persisted.matchPicks.stage1);

    const s2Seeds =
      s1.advancingIds.length === 8 && tournament.stages.stage2.directInviteIds?.length === 8
        ? [...tournament.stages.stage2.directInviteIds, ...s1.advancingIds]
        : tournament.stages.stage2.initialSeeds;
    const s2 = buildSwissBracket(
      tournament.stages.stage2,
      persisted.matchPicks.stage2,
      s2Seeds,
    );

    const s3Seeds =
      s2.advancingIds.length === 8 && tournament.stages.stage3.directInviteIds?.length === 8
        ? [...tournament.stages.stage3.directInviteIds, ...s2.advancingIds]
        : tournament.stages.stage3.initialSeeds;
    const s3 = buildSwissBracket(
      tournament.stages.stage3,
      persisted.matchPicks.stage3,
      s3Seeds,
    );

    const poSeeds =
      s3.advancingIds.length === 8
        ? s3.advancingIds
        : tournament.stages.playoffs.initialSeeds;
    const playoffs = buildPlayoffBracket(
      tournament.stages.playoffs,
      persisted.matchPicks.playoffs,
      poSeeds,
    );

    return {
      stage1: s1,
      stage2: s2,
      stage3: s3,
      playoffs,
      seeds: {
        stage1: tournament.stages.stage1.initialSeeds,
        stage2: s2Seeds,
        stage3: s3Seeds,
        playoffs: poSeeds,
      },
    };
  }, [tournament, persisted.matchPicks]);

  const realSwissBracket = useMemo(() => {
    if (!tournament || !stagePipeline || activeStageId === 'playoffs') return null;
    return buildSwissBracket(
      tournament.stages[activeStageId],
      {},
      stagePipeline.seeds[activeStageId],
    );
  }, [tournament, stagePipeline, activeStageId]);

  const activeSwissCard: SwissPickEmCard = useMemo(() => {
    if (activeStageId === 'playoffs') {
      return {
        threeZero: [null, null],
        advance: [null, null, null, null, null, null],
        zeroThree: [null, null],
      };
    }
    const custom = persisted.customSwissCards[activeStageId];
    if (custom) return custom;
    if (realSwissSim?.recommendedCard) return realSwissSim.recommendedCard;
    return {
      threeZero: [null, null],
      advance: [null, null, null, null, null, null],
      zeroThree: [null, null],
    };
  }, [activeStageId, persisted.customSwissCards, realSwissSim]);

  const activePlayoffCard: PlayoffPickEmCard = useMemo(() => {
    if (persisted.customPlayoffCard) return persisted.customPlayoffCard;
    if (playoffSim?.recommendedCard) return playoffSim.recommendedCard;
    return {
      qfWinners: [null, null, null, null],
      sfWinners: [null, null],
      champion: null,
    };
  }, [persisted.customPlayoffCard, playoffSim]);

  useEffect(() => {
    if (!tournament || !stagePipeline) return;
    let cancelled = false;

    if (activeStageId === 'playoffs') {
      const realMatches = buildPlayoffBracket(
        tournament.stages.playoffs,
        {},
        stagePipeline.seeds.playoffs,
      );
      runPlayoffSimulation({
        matches: realMatches,
        ratings,
        modelMode,
        mapPools,
        card: persisted.customPlayoffCard,
        iterations: 10000,
      }).then((res) => {
        if (!cancelled) setPlayoffSim(res);
      });
    } else {
      const stage = tournament.stages[activeStageId];
      const seedOverride = stagePipeline.seeds[activeStageId];
      const customCard = persisted.customSwissCards[activeStageId] ?? null;

      runSwissSimulation({
        stage,
        ratings,
        modelMode,
        mapPools,
        fixedMatches: stage.matches,
        card: customCard,
        seedOverride,
        iterations: 10000,
      }).then((res) => {
        if (!cancelled) setRealSwissSim(res);
      });

      const userMatches = stagePipeline[activeStageId].rounds.flatMap((r) => r.matches);
      runSwissSimulation({
        stage,
        ratings,
        modelMode,
        mapPools,
        fixedMatches: userMatches,
        card: customCard,
        seedOverride,
        iterations: 6000,
      }).then((res) => {
        if (!cancelled) setCondSwissSim(res);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [
    tournament,
    stagePipeline,
    activeStageId,
    ratings,
    modelMode,
    mapPools,
    persisted.customSwissCards,
    persisted.customPlayoffCard,
  ]);

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-200">
        <div className="max-w-md rounded-xl border border-rose-500/40 bg-slate-900 p-5 text-sm">
          <div className="font-bold text-rose-300">Unable to load tournament data</div>
          <p className="mt-1 text-slate-400">{loadError}</p>
        </div>
      </div>
    );
  }

  if (!tournament || !stagePipeline) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        Loading PGL Major Singapore 2026...
      </div>
    );
  }

  const activeStage = tournament.stages[activeStageId];
  const swissStatuses =
    activeStageId !== 'playoffs' && realSwissBracket
      ? evaluateSwissCardStatuses(realSwissBracket.standings, activeSwissCard)
      : null;

  const playoffStatuses =
    activeStageId === 'playoffs'
      ? evaluatePlayoffCardStatuses(tournament.stages.playoffs.matches, activePlayoffCard)
      : null;

  const handlePickMatchWinner = (matchId: string, winnerId: string) => {
    setPersisted((prev) => {
      const currentStagePicks = { ...prev.matchPicks[activeStageId] };
      if (currentStagePicks[matchId] === winnerId) {
        delete currentStagePicks[matchId];
      } else {
        currentStagePicks[matchId] = winnerId;
      }
      return {
        ...prev,
        matchPicks: {
          ...prev.matchPicks,
          [activeStageId]: currentStagePicks,
        },
      };
    });
  };

  const handleClearStageUserPicks = () => {
    setPersisted((prev) => ({
      ...prev,
      matchPicks: {
        ...prev.matchPicks,
        [activeStageId]: {},
      },
    }));
  };

  const handleApplyBracketToCard = () => {
    if (activeStageId === 'playoffs') {
      const byBucket = new Map(stagePipeline.playoffs.map((m) => [m.bucket, m]));
      const nextCard: PlayoffPickEmCard = {
        qfWinners: [
          byBucket.get('QF1')?.winnerId ?? activePlayoffCard.qfWinners[0],
          byBucket.get('QF2')?.winnerId ?? activePlayoffCard.qfWinners[1],
          byBucket.get('QF3')?.winnerId ?? activePlayoffCard.qfWinners[2],
          byBucket.get('QF4')?.winnerId ?? activePlayoffCard.qfWinners[3],
        ],
        sfWinners: [
          byBucket.get('SF1')?.winnerId ?? activePlayoffCard.sfWinners[0],
          byBucket.get('SF2')?.winnerId ?? activePlayoffCard.sfWinners[1],
        ],
        champion: byBucket.get('GF')?.winnerId ?? activePlayoffCard.champion,
      };
      setPersisted((prev) => ({ ...prev, customPlayoffCard: nextCard }));
    } else {
      const derived = swissBracketToPickEmCard(stagePipeline[activeStageId]);
      setPersisted((prev) => ({
        ...prev,
        customSwissCards: {
          ...prev.customSwissCards,
          [activeStageId]: derived,
        },
      }));
    }
  };

  const isCardCustomized =
    activeStageId === 'playoffs'
      ? Boolean(persisted.customPlayoffCard)
      : Boolean(persisted.customSwissCards[activeStageId]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/90 bg-slate-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-sky-500 px-2 py-1 font-mono text-xs font-black tracking-wider text-slate-950">
              COINOP
            </span>
            <div>
              <h1 className="text-sm font-bold text-slate-100 sm:text-base">
                {tournament.name}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {loaded?.source === 'live-github' ? 'Live Sync' : 'Local Data'}
                </span>
                {hasMapPools && modelMode === 'live' && (
                  <>
                    <span>·</span>
                    <span className="text-sky-300">7-Map Veto Active</span>
                  </>
                )}
                <span>·</span>
                <span>Updated {new Date(tournament.lastUpdated).toLocaleDateString()}</span>
              </div>
            </div>
          </div>

          <nav
            className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1"
            aria-label="Tournament Stages"
          >
            {STAGE_TABS.map((stageId) => {
              const s = tournament.stages[stageId];
              const isSelected = stageId === activeStageId;
              return (
                <button
                  key={stageId}
                  type="button"
                  onClick={() => setActiveStageId(stageId)}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    isSelected
                      ? 'bg-slate-800 text-white shadow-sm ring-1 ring-slate-700'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>{s.name}</span>
                  {s.status === 'completed' && (
                    <span className="rounded bg-slate-700/80 px-1 py-0.5 font-mono text-[9px] text-slate-300">
                      DONE
                    </span>
                  )}
                  {s.status === 'active' && (
                    <span className="rounded bg-emerald-500/20 px-1 py-0.5 font-mono text-[9px] font-bold text-emerald-300">
                      LIVE
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-4 px-4 py-4">
        <PickEmStrip
          stage={activeStage}
          teams={tournament.teams}
          ratings={ratings}
          modelMode={modelMode}
          onModelModeChange={setModelMode}
          swissCard={activeSwissCard}
          swissStatuses={swissStatuses}
          swissSim={realSwissSim}
          onUpdateSwissCard={(next) => {
            if (activeStageId === 'playoffs') return;
            setPersisted((prev) => ({
              ...prev,
              customSwissCards: { ...prev.customSwissCards, [activeStageId]: next },
            }));
          }}
          playoffCard={activePlayoffCard}
          playoffStatuses={playoffStatuses}
          playoffSim={playoffSim}
          onUpdatePlayoffCard={(next) =>
            setPersisted((prev) => ({ ...prev, customPlayoffCard: next }))
          }
          isCustomized={isCardCustomized}
          onUseEnginePicks={() => {
            if (activeStageId === 'playoffs') {
              setPersisted((prev) => ({ ...prev, customPlayoffCard: null }));
            } else {
              setPersisted((prev) => {
                const copy = { ...prev.customSwissCards };
                delete copy[activeStageId];
                return { ...prev, customSwissCards: copy };
              });
            }
          }}
        />

        {activeStageId === 'playoffs' ? (
          <PlayoffBracket
            matches={stagePipeline.playoffs}
            teams={tournament.teams}
            ratings={ratings}
            mapPools={mapPools}
            teamOdds={playoffSim?.teamOdds ?? null}
            modelMode={modelMode}
            hasUserPicks={Object.keys(persisted.matchPicks.playoffs).length > 0}
            onPickMatchWinner={handlePickMatchWinner}
            onClearUserPicks={handleClearStageUserPicks}
            onApplyBracketToCard={handleApplyBracketToCard}
          />
        ) : (
          <SwissGrid
            stage={activeStage}
            bracket={stagePipeline[activeStageId]}
            teams={tournament.teams}
            ratings={ratings}
            mapPools={mapPools}
            conditionalOdds={condSwissSim?.teamOdds ?? realSwissSim?.teamOdds ?? null}
            modelMode={modelMode}
            hasUserMatchPicks={Object.keys(persisted.matchPicks[activeStageId]).length > 0}
            onPickMatchWinner={handlePickMatchWinner}
            onClearUserPicks={handleClearStageUserPicks}
            onApplyBracketToCard={handleApplyBracketToCard}
          />
        )}
      </main>

      <footer className="border-t border-slate-900 px-4 py-3 text-center text-[11px] text-slate-500">
        Valve VRS baseline · Live fixtures via PandaScore · Map pool &amp; veto data via{' '}
        <a
          href="https://liquipedia.net/counterstrike/"
          target="_blank"
          rel="noreferrer"
          className="text-slate-400 underline hover:text-slate-200"
        >
          Liquipedia
        </a>{' '}
        (CC-BY-SA 3.0)
      </footer>
    </div>
  );
}

export default App;