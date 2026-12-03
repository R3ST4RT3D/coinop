import type { PartialEngineConfig } from '../engine/config';
import type { MapName, MapRecord, TeamProfile } from '../engine/types';
import { computeMapOffsetsFromRecords } from '../engine/veto';

export interface ImportedTeamRow {
  id: string;
  name?: string;
  initialSeed?: number;
  fundamentalRating?: number;
  marketRating?: number;
  vrsPoints?: number;
  formOffset?: number;
  mapOffsets?: Partial<Record<MapName, number>>;
  mapRecords?: Partial<Record<MapName, MapRecord>>;
  badge?: {
    tag?: string;
    primary?: string;
    accent?: string;
  };
}

const DEFAULT_PALETTE = [
  { primary: '#38bdf8', accent: '#0c4a6e' },
  { primary: '#f59e0b', accent: '#1c1917' },
  { primary: '#22c55e', accent: '#052e16' },
  { primary: '#f43f5e', accent: '#1f2937' },
  { primary: '#c084fc', accent: '#2e1065' },
  { primary: '#facc15', accent: '#111827' },
];

/**
 * Parses a "14W-5L" or "14-5" or "14/5" string into a MapRecord.
 */
export function parseRecordString(raw: string): MapRecord | null {
  const cleaned = raw.trim().toUpperCase();
  const wlMatch = cleaned.match(/^(\d+)\s*W\s*[-/:\s]\s*(\d+)\s*L$/);
  if (wlMatch) {
    return { wins: Number(wlMatch[1]), losses: Number(wlMatch[2]) };
  }
  const pairMatch = cleaned.match(/^(\d+)\s*[-/]\s*(\d+)$/);
  if (pairMatch) {
    return { wins: Number(pairMatch[1]), losses: Number(pairMatch[2]) };
  }
  return null;
}

/**
 * Parses CSV text with headers:
 * id,name,seed,fundamentalRating,marketRating,vrsPoints,formOffset,Dust2,Mirage,Inferno,Nuke,Ancient,Anubis,Cache
 * Map cells can be "12W-4L", "12-4", or numeric offsets like "+45".
 */
export function parseTeamsCsv(csvText: string): ImportedTeamRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one team row.');
  }

  const headers = lines[0].split(',').map((h) => h.trim());
  const idIdx = headers.findIndex((h) => h.toLowerCase() === 'id');
  if (idIdx === -1) {
    throw new Error('CSV header must include an "id" column.');
  }

  const findCol = (names: string[]) =>
    headers.findIndex((h) => names.some((n) => h.toLowerCase() === n.toLowerCase()));

  const nameIdx = findCol(['name', 'team']);
  const seedIdx = findCol(['seed', 'initialSeed']);
  const fundIdx = findCol(['fundamentalRating', 'fundamental', 'elo']);
  const mktIdx = findCol(['marketRating', 'market']);
  const vrsIdx = findCol(['vrsPoints', 'vrs']);
  const gutIdx = findCol(['formOffset', 'gut']);

  const metaIndices = new Set(
    [idIdx, nameIdx, seedIdx, fundIdx, mktIdx, vrsIdx, gutIdx].filter((i) => i >= 0),
  );

  const rows: ImportedTeamRow[] = [];

  for (let r = 1; r < lines.length; r++) {
    const cols = lines[r].split(',').map((c) => c.trim());
    const id = cols[idIdx]?.trim();
    if (!id) continue;

    const mapRecords: Partial<Record<MapName, MapRecord>> = {};
    const mapOffsets: Partial<Record<MapName, number>> = {};

    headers.forEach((header, idx) => {
      if (metaIndices.has(idx)) return;
      const cell = cols[idx] ?? '';
      if (!cell) return;

      const rec = parseRecordString(cell);
      if (rec) {
        mapRecords[header] = rec;
        return;
      }

      const num = Number(cell);
      if (Number.isFinite(num)) {
        mapOffsets[header] = num;
      }
    });

    const parseNum = (idx: number): number | undefined => {
      if (idx < 0 || !cols[idx]) return undefined;
      const n = Number(cols[idx]);
      return Number.isFinite(n) ? n : undefined;
    };

    rows.push({
      id,
      name: nameIdx >= 0 && cols[nameIdx] ? cols[nameIdx] : id,
      initialSeed: parseNum(seedIdx),
      fundamentalRating: parseNum(fundIdx),
      marketRating: parseNum(mktIdx),
      vrsPoints: parseNum(vrsIdx),
      formOffset: parseNum(gutIdx),
      mapRecords: Object.keys(mapRecords).length > 0 ? mapRecords : undefined,
      mapOffsets: Object.keys(mapOffsets).length > 0 ? mapOffsets : undefined,
    });
  }

  return rows;
}

/**
 * Normalizes imported team rows into full TeamProfile[] objects, deriving
 * Empirical Bayes mapOffsets from mapRecords whenever explicit offsets aren't given.
 */
export function buildTeamProfilesFromImport(
  rows: readonly ImportedTeamRow[],
  fallbackTeams: readonly TeamProfile[],
  config?: PartialEngineConfig,
): TeamProfile[] {
  if (rows.length !== 16) {
    throw new Error(`Expected 16 teams for a Swiss stage import, got ${rows.length}.`);
  }

  const fallbackById = new Map(fallbackTeams.map((t) => [t.id, t]));

  return rows.map((row, idx) => {
    const id = row.id.trim();
    if (!id) {
      throw new Error(`Team at index ${idx} is missing a valid id.`);
    }

    const existing = fallbackById.get(id);
    const palette = DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];

    const baseFromVrs =
      row.vrsPoints !== undefined && Number.isFinite(row.vrsPoints)
        ? row.vrsPoints
        : undefined;

    const fundamentalRating =
      row.fundamentalRating ?? baseFromVrs ?? existing?.fundamentalRating ?? 1750;
    const marketRating =
      row.marketRating ?? baseFromVrs ?? existing?.marketRating ?? fundamentalRating;

    if (!Number.isFinite(fundamentalRating) || !Number.isFinite(marketRating)) {
      throw new Error(`Invalid rating for team "${id}".`);
    }

    const derivedOffsets = row.mapRecords
      ? computeMapOffsetsFromRecords(row.mapRecords, config)
      : {};

    const mergedOffsets: Partial<Record<MapName, number>> = {
      ...derivedOffsets,
      ...(row.mapOffsets ?? {}),
    };

    return {
      id,
      name: row.name?.trim() || existing?.name || id,
      badge: {
        tag: row.badge?.tag?.trim() || existing?.badge.tag || id.slice(0, 4).toUpperCase(),
        primary: row.badge?.primary || existing?.badge.primary || palette.primary,
        accent: row.badge?.accent || existing?.badge.accent || palette.accent,
      },
      initialSeed: row.initialSeed ?? existing?.initialSeed ?? idx + 1,
      fundamentalRating,
      marketRating,
      standInPenalty: existing?.standInPenalty,
      formOffset: row.formOffset ?? existing?.formOffset ?? 0,
      mapOffsets: mergedOffsets,
      mapRecords: row.mapRecords,
    };
  });
}

export function parseAndBuildTeams(
  rawText: string,
  format: 'json' | 'csv',
  fallbackTeams: readonly TeamProfile[],
  config?: PartialEngineConfig,
): TeamProfile[] {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Input is empty. Paste JSON or CSV team data first.');
  }

  let rows: ImportedTeamRow[];
  if (format === 'json') {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error('JSON input must be an array of 16 team objects.');
    }
    rows = parsed as ImportedTeamRow[];
  } else {
    rows = parseTeamsCsv(trimmed);
  }

  return buildTeamProfilesFromImport(rows, fallbackTeams, config);
}

export function buildSampleCsvFromTeams(teams: readonly TeamProfile[]): string {
  const maps = ['Dust2', 'Mirage', 'Inferno', 'Nuke', 'Ancient', 'Anubis', 'Cache'];
  const header = ['id', 'name', 'seed', 'fundamentalRating', 'marketRating', ...maps].join(',');
  const lines = teams.map((t) => {
    const mapCells = maps.map((m) => {
      const rec = t.mapRecords?.[m];
      if (rec) return `${rec.wins}W-${rec.losses}L`;
      const off = t.mapOffsets[m];
      return off !== undefined ? String(Math.round(off)) : '';
    });
    return [t.id, t.name, t.initialSeed, t.fundamentalRating, t.marketRating, ...mapCells].join(',');
  });
  return [header, ...lines].join('\n');
}