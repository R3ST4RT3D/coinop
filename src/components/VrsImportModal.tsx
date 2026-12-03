import { useState } from 'react';
import type { PartialEngineConfig } from '../engine/config';
import type { TeamProfile } from '../engine/types';
import { buildSampleCsvFromTeams, parseAndBuildTeams } from '../data/vrsImporter';

interface VrsImportModalProps {
  open: boolean;
  currentTeams: TeamProfile[];
  engineConfig?: PartialEngineConfig;
  onClose: () => void;
  onApplyTeams: (nextTeams: TeamProfile[]) => void;
}

export function VrsImportModal({
  open,
  currentTeams,
  engineConfig,
  onClose,
  onApplyTeams,
}: VrsImportModalProps) {
  const [format, setFormat] = useState<'json' | 'csv'>('csv');
  const [rawText, setRawText] = useState<string>(() => buildSampleCsvFromTeams(currentTeams));
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleLoadSample = (targetFormat: 'json' | 'csv') => {
    setFormat(targetFormat);
    setError(null);
    if (targetFormat === 'csv') {
      setRawText(buildSampleCsvFromTeams(currentTeams));
    } else {
      const compact = currentTeams.map((t) => ({
        id: t.id,
        name: t.name,
        initialSeed: t.initialSeed,
        fundamentalRating: t.fundamentalRating,
        marketRating: t.marketRating,
        mapRecords: t.mapRecords,
        mapOffsets: t.mapOffsets,
      }));
      setRawText(JSON.stringify(compact, null, 2));
    }
  };

  const handleApply = () => {
    try {
      const profiles = parseAndBuildTeams(rawText, format, currentTeams, engineConfig);
      setError(null);
      onApplyTeams(profiles);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col rounded-xl border border-zinc-700 bg-[#0d1117] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <div>
            <h2 className="font-mono text-sm font-bold tracking-wider text-amber-300 uppercase">
              Import VRS / Ratings &amp; Map Records (16 Teams)
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Map W-L records (e.g. <code className="text-zinc-200">12W-4L</code>) are automatically
              shrunk into Elo map offsets via Empirical Bayes.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono text-xs text-zinc-300 hover:border-zinc-500 cursor-pointer"
          >
            CLOSE ✕
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
          <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
            {(['csv', 'json'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => handleLoadSample(f)}
                className={`rounded-md px-3 py-1 text-[11px] font-semibold uppercase transition cursor-pointer ${
                  format === f
                    ? 'bg-amber-400 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {f.toUpperCase()}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => handleLoadSample(format)}
            className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 cursor-pointer"
          >
            LOAD CURRENT FIELD TEMPLATE
          </button>
        </div>

        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={14}
          spellCheck={false}
          className="mt-3 w-full flex-1 rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs text-zinc-200 focus:border-amber-400 focus:outline-none"
        />

        {error && (
          <div className="mt-3 rounded-lg border border-rose-500/50 bg-rose-950/40 px-3 py-2 font-mono text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-xs text-zinc-300 hover:border-zinc-500 cursor-pointer"
          >
            CANCEL
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-4 py-1.5 font-mono text-xs font-bold text-emerald-200 hover:bg-emerald-500/30 cursor-pointer"
          >
            APPLY &amp; RE-SIMULATE
          </button>
        </div>
      </div>
    </div>
  );
}