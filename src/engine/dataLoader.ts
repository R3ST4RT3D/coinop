import type { MapPoolDataset, TournamentData } from '../types/tournament';

const RAW_GITHUB_BASE =
  'https://raw.githubusercontent.com/R3ST4RTED/coinop/main/public/tournaments';

export interface LoadedTournament {
  data: TournamentData;
  mapPools: MapPoolDataset | null;
  source: 'live-github' | 'local-bundle';
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function loadOptionalMapPools(tournamentId: string): Promise<MapPoolDataset | null> {
  const localUrl = `${import.meta.env.BASE_URL}tournaments/${tournamentId}-maps.json`;
  const remoteUrl = `${RAW_GITHUB_BASE}/${tournamentId}-maps.json?t=${Date.now()}`;

  const tryParse = async (url: string): Promise<MapPoolDataset | null> => {
    const json = await fetchJsonWithTimeout<MapPoolDataset>(url, 4000);
    if (!json || !Array.isArray(json.activeMapPool) || !json.teams) return null;
    return json;
  };

  if (import.meta.env.DEV) {
    return tryParse(`${localUrl}?t=${Date.now()}`).catch(() => null);
  }

  return tryParse(remoteUrl).catch(() => tryParse(localUrl).catch(() => null));
}

export async function loadTournamentData(
  tournamentId = 'pgl-singapore-2026',
): Promise<LoadedTournament> {
  const localUrl = `${import.meta.env.BASE_URL}tournaments/${tournamentId}.json`;

  const validateTournament = (json: TournamentData): TournamentData => {
    if (!json || json.version !== 2 || !json.stages || !json.teams) {
      throw new Error('Invalid v2 tournament JSON payload');
    }
    return json;
  };

  const mapPoolsPromise = loadOptionalMapPools(tournamentId);

  if (import.meta.env.DEV) {
    const [data, mapPools] = await Promise.all([
      fetchJsonWithTimeout<TournamentData>(`${localUrl}?t=${Date.now()}`, 5000).then(
        validateTournament,
      ),
      mapPoolsPromise,
    ]);
    return { data, mapPools, source: 'local-bundle' };
  }

  try {
    const remoteUrl = `${RAW_GITHUB_BASE}/${tournamentId}.json?t=${Date.now()}`;
    const [data, mapPools] = await Promise.all([
      fetchJsonWithTimeout<TournamentData>(remoteUrl, 5000).then(validateTournament),
      mapPoolsPromise,
    ]);
    return { data, mapPools, source: 'live-github' };
  } catch {
    const [data, mapPools] = await Promise.all([
      fetchJsonWithTimeout<TournamentData>(localUrl, 5000).then(validateTournament),
      mapPoolsPromise,
    ]);
    return { data, mapPools, source: 'local-bundle' };
  }
}