import { DEFAULT_ENGINE_CONFIG, type PartialEngineConfig } from '../engine/config';

interface EngineConfigDrawerProps {
  open: boolean;
  config: PartialEngineConfig;
  formShockStdDev: number;
  onChangeConfig: (next: PartialEngineConfig) => void;
  onChangeFormShock: (shock: number) => void;
  onResetDefaults: () => void;
}

export function EngineConfigDrawer({
  open,
  config,
  formShockStdDev,
  onChangeConfig,
  onChangeFormShock,
  onResetDefaults,
}: EngineConfigDrawerProps) {
  if (!open) return null;

  const eloScale = config.eloScale ?? DEFAULT_ENGINE_CONFIG.eloScale;
  const passThreshold = config.pickEm?.passThreshold ?? DEFAULT_ENGINE_CONFIG.pickEm.passThreshold;
  const mapShrinkagePrior =
    config.mapShrinkagePrior ?? DEFAULT_ENGINE_CONFIG.mapShrinkagePrior;
  const criticalCollisionProb =
    config.radar?.criticalCollisionProb ?? DEFAULT_ENGINE_CONFIG.radar.criticalCollisionProb;

  return (
    <section className="rounded-xl border border-amber-500/30 bg-[#0d1117]/95 p-4 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-2.5">
        <div>
          <h3 className="font-mono text-xs font-bold tracking-wider text-amber-300 uppercase">
            Engine Configuration (Zero-Hardcode Parameters)
          </h3>
          <p className="text-[11px] text-zinc-400">
            Tune logistic scaling, form variance, pass cutoffs, and radar sensitivity.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetDefaults}
          className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] text-zinc-200 hover:border-zinc-500 transition cursor-pointer"
        >
          RESTORE DEFAULTS
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5 font-mono text-xs">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] text-zinc-400 uppercase">ELO Scale (Default 400)</span>
          <input
            type="number"
            min={200}
            max={1200}
            step={25}
            value={eloScale}
            onChange={(e) =>
              onChangeConfig({ ...config, eloScale: Math.max(100, Number(e.target.value) || 400) })
            }
            className="rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 tabular-nums"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] text-zinc-400 uppercase">Form Shock StdDev (+/- Elo)</span>
          <input
            type="number"
            min={0}
            max={150}
            step={5}
            value={formShockStdDev}
            onChange={(e) => onChangeFormShock(Math.max(0, Number(e.target.value) || 0))}
            className="rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 tabular-nums"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] text-zinc-400 uppercase">Pass Threshold (of 10)</span>
          <input
            type="number"
            min={1}
            max={10}
            step={1}
            value={passThreshold}
            onChange={(e) =>
              onChangeConfig({
                ...config,
                pickEm: {
                  ...config.pickEm,
                  passThreshold: Math.min(10, Math.max(1, Number(e.target.value) || 5)),
                },
              })
            }
            className="rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 tabular-nums"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] text-zinc-400 uppercase">Map Shrinkage Prior</span>
          <input
            type="number"
            min={0}
            max={30}
            step={1}
            value={mapShrinkagePrior}
            onChange={(e) =>
              onChangeConfig({
                ...config,
                mapShrinkagePrior: Math.max(0, Number(e.target.value) || 0),
              })
            }
            className="rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 tabular-nums"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] text-zinc-400 uppercase">Radar Alert Cutoff (0..1)</span>
          <input
            type="number"
            min={0.05}
            max={0.95}
            step={0.05}
            value={criticalCollisionProb}
            onChange={(e) =>
              onChangeConfig({
                ...config,
                radar: {
                  ...config.radar,
                  criticalCollisionProb: Math.min(1, Math.max(0.01, Number(e.target.value) || 0.35)),
                },
              })
            }
            className="rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 tabular-nums"
          />
        </label>
      </div>
    </section>
  );
}