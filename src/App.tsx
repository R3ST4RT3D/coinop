import { useCallback, useEffect, useRef, useState } from 'react';
import { PGL_SINGAPORE_2026_STAGE3 } from './data/presets';
import { DEFAULT_ENGINE_CONFIG, type PartialEngineConfig } from './engine/config';
import type { RootingMatchImpact } from './engine/optimizer';
import type { PickEmCard, TeamProfile } from './engine/types';
import { CoinopWorkerClient } from './workers/simClient';
import type { SimulationSnapshot } from './workers/protocol';
import { PickEmBoard } from './components/PickEmBoard';
import { LiveTrackerPanel } from './components/LiveTrackerPanel';
import { OddsAndGutPanel } from './components/OddsAndGutPanel';
import { EngineConfigDrawer } from './components/EngineConfigDrawer';

const PRESET = PGL_SINGAPORE_2026_STAGE3;

export function App() {
  const clientRef = useRef<CoinopWorkerClient | null>(null);

  const [teams, setTeams] = useState<TeamProfile[]>(() =>
    PRESET.teams.map((t) => ({ ...t, formOffset: t.formOffset ?? 0 })),
  );
  const [card, setCard] = useState<PickEmCard>(PRESET.defaultCard);
  const [activeModel, setActiveModel] = useState<'fundamental' | 'market'>('fundamental');
  const [numSims, setNumSims] = useState<number>(10000);
  const [formShockStdDev, setFormShockStdDev] = useState<number>(25);
  const [seed, setSeed] = useState<number>(20261203);
  const [engineConfig, setEngineConfig] = useState<PartialEngineConfig>({});
  const [configOpen, setConfigOpen] = useState<boolean>(false);

  const [lockedWinners, setLockedWinners] = useState<Record<string, string>>({});
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null);
  const [rootingGuide, setRootingGuide] = useState<RootingMatchImpact[] | null>(null);
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [isComputingRooting, setIsComputingRooting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Lazily instantiate Web Worker once
  if (!clientRef.current) {
    clientRef.current = new CoinopWorkerClient();
  }

  useEffect(() => {
    return () => {
      clientRef.current?.terminate();
      clientRef.current = null;
    };
  }, []);

  const triggerFullSimulation = useCallback(
    async (targetCard: PickEmCard) => {
      const client = clientRef.current;
      if (!client) return;

      setIsSimulating(true);
      setErrorMsg(null);
      try {
        const res = await client.runSimulation({
          teams,
          mapPool: PRESET.mapPool,
          formatConfig: PRESET.formatConfig,
          numSims,
          formShockStdDev,
          seed,
          activeCard: targetCard,
          lockedCurrentRoundWinners:
            Object.keys(lockedWinners).length > 0 ? lockedWinners : undefined,
          engineConfig,
        });
        setSnapshot(res);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setIsSimulating(false);
      }
    },
    [teams, numSims, formShockStdDev, seed, lockedWinners, engineConfig],
  );

  // Run initial & parameter-change simulations off-thread
  useEffect(() => {
    void triggerFullSimulation(card);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teams, numSims, formShockStdDev, seed, lockedWinners, engineConfig]);

  // Fast (<1ms) card re-evaluation when user edits slots without changing sim parameters
  const handleCardChange = async (nextCard: PickEmCard) => {
    setCard(nextCard);
    setRootingGuide(null);

    const client = clientRef.current;
    if (!client || !snapshot) {
      void triggerFullSimulation(nextCard);
      return;
    }

    try {
      const evalRes = await client.evaluateCard({
        card: nextCard,
        formatConfig: PRESET.formatConfig,
        engineConfig,
      });
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              activeCardFundamental: evalRes.fundamental,
              activeCardMarket: evalRes.market,
              activeCardCollisions: evalRes.collisions,
            }
          : prev,
      );
    } catch {
      void triggerFullSimulation(nextCard);
    }
  };

  const handleComputeRooting = async () => {
    const client = clientRef.current;
    if (!client) return;

    setIsComputingRooting(true);
    setErrorMsg(null);
    try {
      const impacts = await client.computeRooting({
        card,
        teams,
        currentState: {
          round: 1,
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
        },
        mapPool: PRESET.mapPool,
        formatConfig: PRESET.formatConfig,
        model: activeModel,
        simsPerBranch: Math.min(2000, Math.max(500, Math.floor(numSims / 5))),
        formShockStdDev,
        seed: seed + 77,
        lockedCurrentRoundWinners:
          Object.keys(lockedWinners).length > 0 ? lockedWinners : undefined,
        engineConfig,
      });
      setRootingGuide(impacts);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsComputingRooting(false);
    }
  };

  const handleChangeFormOffset = (teamId: string, formOffset: number) => {
    setTeams((prev) => prev.map((t) => (t.id === teamId ? { ...t, formOffset } : t)));
    setRootingGuide(null);
  };

  const handleResetGutChecks = () => {
    setTeams((prev) => prev.map((t) => ({ ...t, formOffset: 0 })));
    setRootingGuide(null);
  };

  const handleToggleMatchWinner = (matchKey: string, winnerId: string | undefined) => {
    setLockedWinners((prev) => {
      const next = { ...prev };
      if (!winnerId) delete next[matchKey];
      else next[matchKey] = winnerId;
      return next;
    });
    setRootingGuide(null);
  };

  const handleApplyLiveRound1Snapshot = () => {
    if (PRESET.liveRound1Winners) {
      setLockedWinners({ ...PRESET.liveRound1Winners });
      setRootingGuide(null);
    }
  };

  const passThreshold =
    engineConfig.pickEm?.passThreshold ?? DEFAULT_ENGINE_CONFIG.pickEm.passThreshold;

  const activeOdds =
    snapshot === null
      ? null
      : activeModel === 'fundamental'
        ? snapshot.fundamentalOdds
        : snapshot.marketOdds;

  return (
    <div className="min-h-screen text-zinc-100 pb-12">
      {/* Top Arcade-Tactical Bar */}
      <header className="sticky top-0 z-20 border-b border-zinc-800/90 bg-[#090c10]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-amber-400/50 bg-amber-500/10 font-mono text-sm font-black text-amber-300">
              CO
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-mono text-base font-extrabold tracking-widest text-zinc-100 uppercase">
                  COINOP
                </h1>
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                  {PRESET.name}
                </span>
              </div>
              <p className="font-mono text-[11px] text-zinc-400">
                {PRESET.stageLabel} ·{' '}
                {snapshot ? (
                  <span className="text-emerald-400 tabular-nums">
                    {snapshot.numSims.toLocaleString()} SIMS IN {snapshot.elapsedMs.toFixed(0)}ms
                  </span>
                ) : (
                  <span>INITIALIZING WORKER...</span>
                )}
                {isSimulating && <span className="ml-2 text-amber-300">[UPDATING]</span>}
              </p>
            </div>
          </div>

          {/* Simulation Controls */}
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
              {(['fundamental', 'market'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setActiveModel(m)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase transition cursor-pointer ${
                    activeModel === m
                      ? 'bg-amber-400 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {m === 'fundamental' ? 'Fundamental' : 'Market'}
                </button>
              ))}
            </div>

            <select
              value={numSims}
              onChange={(e) => setNumSims(Number(e.target.value))}
              aria-label="Monte Carlo simulation count"
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 tabular-nums cursor-pointer"
            >
              <option value={2500}>2,500 Sims</option>
              <option value={10000}>10,000 Sims</option>
              <option value={25000}>25,000 Sims</option>
            </select>

            <button
              type="button"
              onClick={() => setSeed((s) => s + 1)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-200 hover:border-zinc-500 transition cursor-pointer"
              title="Cycle deterministic PRNG seed"
            >
              SEED #{seed}
            </button>

            <button
              type="button"
              onClick={() => setConfigOpen((v) => !v)}
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                configOpen
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500'
              }`}
            >
              ⚙️ ENGINE CFG
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto mt-5 flex max-w-7xl flex-col gap-4 px-4">
        {errorMsg && (
          <div className="rounded-lg border border-rose-500/50 bg-rose-950/40 px-4 py-2.5 font-mono text-xs text-rose-200">
            ENGINE ERROR: {errorMsg}
          </div>
        )}

        <EngineConfigDrawer
          open={configOpen}
          config={engineConfig}
          formShockStdDev={formShockStdDev}
          onChangeConfig={(next) => {
            setEngineConfig(next);
            setRootingGuide(null);
          }}
          onChangeFormShock={(shock) => {
            setFormShockStdDev(shock);
            setRootingGuide(null);
          }}
          onResetDefaults={() => {
            setEngineConfig({});
            setFormShockStdDev(25);
            setRootingGuide(null);
          }}
        />

        <PickEmBoard
          teams={teams}
          card={card}
          evalFundamental={snapshot?.activeCardFundamental ?? null}
          evalMarket={snapshot?.activeCardMarket ?? null}
          collisions={snapshot?.activeCardCollisions ?? null}
          optFundamental={snapshot?.optimalPassRateFundamental ?? null}
          optMarket={snapshot?.optimalPassRateMarket ?? null}
          optMinimax={snapshot?.optimalMinimax ?? null}
          passThreshold={passThreshold}
          onChangeCard={handleCardChange}
        />

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-7">
            <OddsAndGutPanel
              teams={teams}
              odds={activeOdds}
              activeModel={activeModel}
              onChangeFormOffset={handleChangeFormOffset}
              onResetGutChecks={handleResetGutChecks}
            />
          </div>

          <div className="xl:col-span-5">
            <LiveTrackerPanel
              teams={teams}
              formatConfig={PRESET.formatConfig}
              baseRound={1}
              lockedWinners={lockedWinners}
              hasPresetLiveRound1={Boolean(PRESET.liveRound1Winners)}
              rootingGuide={rootingGuide}
              isComputingRooting={isComputingRooting}
              onToggleMatchWinner={handleToggleMatchWinner}
              onApplyLiveRound1Snapshot={handleApplyLiveRound1Snapshot}
              onClearLocks={() => {
                setLockedWinners({});
                setRootingGuide(null);
              }}
              onComputeRooting={handleComputeRooting}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;