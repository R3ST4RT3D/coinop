import type { TournamentData } from '../types/tournament';

const RAW_GITHUB_BASE =
  'https://raw.githubusercontent.com/R3ST4RTED/coinop/main/public/tournaments';

export interface LoadedTournament {
  data: TournamentData;
  source: 'live-github' | 'local-bundle';
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<TournamentData> {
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
    const json = (await res.json()) as TournamentData;
    if (!json || json.version !== 2 || !json.stages || !json.teams) {
      throw new Error('Invalid v2 tournament JSON payload');
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

export async function loadTournamentData(
  tournamentId = 'pgl-singapore-2026',
): Promise<LoadedTournament> {
  const localUrl = `${import.meta.env.BASE_URL}tournaments/${tournamentId}.json`;

  // In local dev, read your workspace JSON directly so edits reflect immediately
  if (import.meta.env.DEV) {
    const data = await fetchJsonWithTimeout(`${localUrl}?t=${Date.now()}`, 5000);
    return { data, source: 'local-bundle' };
  }

  // In production (GitHub Pages), pull the latest cron-committed JSON from raw GitHub first
  try {
    const remoteUrl = `${RAW_GITHUB_BASE}/${tournamentId}.json?t=${Date.now()}`;
    const data = await fetchJsonWithTimeout(remoteUrl, 5000);
    return { data, source: 'live-github' };
  } catch {
    const data = await fetchJsonWithTimeout(localUrl, 5000);
    return { data, source: 'local-bundle' };
  }
}