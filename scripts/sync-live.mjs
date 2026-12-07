import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const ROOT = process.cwd();
const DATA_PATH = path.join(ROOT, 'public', 'tournaments', 'pgl-singapore-2026.json');
const ALIAS_PATH = path.join(ROOT, 'scripts', 'team-aliases.json');
const PANDASCORE_BASE = 'https://api.pandascore.co';
const FORCE = process.argv.includes('--force');

function normalizeKey(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function buildAliasLookup(aliasMap) {
  const lookup = new Map();
  for (const [canonicalId, entry] of Object.entries(aliasMap)) {
    lookup.set(normalizeKey(canonicalId), canonicalId);
    lookup.set(normalizeKey(entry.name), canonicalId);
    lookup.set(normalizeKey(entry.shortName), canonicalId);
    for (const alias of entry.aliases ?? []) {
      lookup.set(normalizeKey(alias), canonicalId);
    }
  }
  return lookup;
}

function resolveTeamId(opponent, aliasLookup, existingTeams) {
  if (!opponent) return null;
  const candidates = [opponent.slug, opponent.name, opponent.acronym];
  for (const candidate of candidates) {
    const hit = aliasLookup.get(normalizeKey(candidate));
    if (hit) return hit;
  }
  const fallbackId = String(opponent.slug || opponent.name || opponent.id)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

  if (fallbackId && !existingTeams[fallbackId]) {
    existingTeams[fallbackId] = {
      id: fallbackId,
      name: opponent.name || fallbackId.toUpperCase(),
      shortName: (opponent.acronym || opponent.name?.slice(0, 4) || fallbackId).toUpperCase(),
      logo: opponent.image_url || undefined,
      preMajorVrs: 1550,
      vrsRank: 32,
      entryStage: 'stage1',
    };
  }
  return fallbackId || null;
}

function mapFormat(numberOfGames) {
  if (numberOfGames >= 5) return 'BO5';
  if (numberOfGames >= 3) return 'BO3';
  return 'BO1';
}

function mapStatus(psStatus) {
  if (psStatus === 'finished') return 'finished';
  if (psStatus === 'running') return 'live';
  return 'upcoming';
}

function inferStageId(match, configuredIds = {}) {
  const tId = match.tournament_id;
  for (const [stageId, id] of Object.entries(configuredIds)) {
    if (id && Number(id) === Number(tId)) return stageId;
  }

  const label = `${match.tournament?.name ?? ''} ${match.tournament?.slug ?? ''}`.toLowerCase();
  if (label.includes('playoff') || label.includes('champions')) return 'playoffs';
  if (label.includes('stage 3') || label.includes('stage-3') || label.includes('legends')) return 'stage3';
  if (label.includes('stage 2') || label.includes('stage-2') || label.includes('elimination')) return 'stage2';
  if (label.includes('stage 1') || label.includes('stage-1') || label.includes('opening')) return 'stage1';
  return null;
}

function extractMapScores(psMatch, teamAPandaId, teamBPandaId) {
  if (!Array.isArray(psMatch.games)) return [];
  const scores = [];
  for (const game of psMatch.games) {
    if (game.status !== 'finished') continue;
    // PandaScore free tier includes winner per game; round counts appear when available
    if (Array.isArray(game.results) && game.results.length === 2) {
      const resA = game.results.find((r) => r.team_id === teamAPandaId);
      const resB = game.results.find((r) => r.team_id === teamBPandaId);
      if (resA && resB && typeof resA.score === 'number' && typeof resB.score === 'number') {
        scores.push({
          map: game.map?.name,
          scoreA: resA.score,
          scoreB: resB.score,
        });
      }
    }
  }
  return scores;
}

async function fetchPandaScore(endpoint, token) {
  const url = `${PANDASCORE_BASE}${endpoint}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`PandaScore ${res.status} on ${endpoint}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

function isWithinActiveWindow(windowConfig) {
  if (!windowConfig?.startDate || !windowConfig?.endDate) return true;
  const now = new Date();
  const start = new Date(`${windowConfig.startDate}T00:00:00Z`);
  const end = new Date(`${windowConfig.endDate}T23:59:59Z`);
  return now >= start && now <= end;
}

async function main() {
  const rawTournament = await fs.readFile(DATA_PATH, 'utf8');
  const tournament = JSON.parse(rawTournament);

  if (!FORCE && !isWithinActiveWindow(tournament.activeWindow)) {
    console.log(
      `[sync:live] Outside activeWindow (${tournament.activeWindow.startDate}..${tournament.activeWindow.endDate}). Pass --force to override.`
    );
    return;
  }

  const token = process.env.PANDASCORE_TOKEN;
  if (!token) {
    console.error('[sync:live] Missing PANDASCORE_TOKEN environment variable.');
    process.exit(1);
  }

  const aliasMap = JSON.parse(await fs.readFile(ALIAS_PATH, 'utf8'));
  const aliasLookup = buildAliasLookup(aliasMap);

  // Collect PandaScore matches by configured tournamentIds or seriesSlug
  const configuredIds = tournament.pandascore?.tournamentIds ?? {};
  const tournamentIdList = Object.values(configuredIds).filter(Boolean);
  let psMatches = [];

  if (tournamentIdList.length > 0) {
    const joined = tournamentIdList.join(',');
    psMatches = await fetchPandaScore(
      `/csgo/matches?filter[tournament_id]=${encodeURIComponent(joined)}&sort=scheduled_at&per_page=100`,
      token
    );
  } else if (tournament.pandascore?.seriesSlug) {
    const seriesList = await fetchPandaScore(
      `/csgo/series?search[slug]=${encodeURIComponent(tournament.pandascore.seriesSlug)}&per_page=10`,
      token
    );
    const matchedSeries = seriesList[0];
    if (!matchedSeries) {
      console.warn(
        `[sync:live] No PandaScore series found for slug "${tournament.pandascore.seriesSlug}". Skipping update.`
      );
      return;
    }
    psMatches = await fetchPandaScore(
      `/csgo/matches?filter[serie_id]=${matchedSeries.id}&sort=scheduled_at&per_page=100`,
      token
    );
  } else {
    console.warn('[sync:live] No pandascore.seriesSlug or tournamentIds configured.');
    return;
  }

  let updatedCount = 0;

  for (const psMatch of psMatches) {
    const stageId = inferStageId(psMatch, configuredIds);
    if (!stageId || !tournament.stages[stageId]) continue;

    const stage = tournament.stages[stageId];
    const oppA = psMatch.opponents?.[0]?.opponent ?? null;
    const oppB = psMatch.opponents?.[1]?.opponent ?? null;

    const teamAId = resolveTeamId(oppA, aliasLookup, tournament.teams);
    const teamBId = resolveTeamId(oppB, aliasLookup, tournament.teams);

    // Sync logos when PandaScore provides them
    if (teamAId && oppA?.image_url && tournament.teams[teamAId]) {
      tournament.teams[teamAId].logo = oppA.image_url;
    }
    if (teamBId && oppB?.image_url && tournament.teams[teamBId]) {
      tournament.teams[teamBId].logo = oppB.image_url;
    }

    const resA = psMatch.results?.find((r) => r.team_id === oppA?.id);
    const resB = psMatch.results?.find((r) => r.team_id === oppB?.id);
    const status = mapStatus(psMatch.status);
    const locked = status === 'finished';

    let winnerId = null;
    if (locked && psMatch.winner_id) {
      if (psMatch.winner_id === oppA?.id) winnerId = teamAId;
      else if (psMatch.winner_id === oppB?.id) winnerId = teamBId;
    }

    const mapScores = extractMapScores(psMatch, oppA?.id, oppB?.id);

    // Match existing slot by pandascoreId or by team pair within the same stage
    const existing = stage.matches.find(
      (m) =>
        (m.pandascoreId && m.pandascoreId === psMatch.id) ||
        (teamAId &&
          teamBId &&
          ((m.teamAId === teamAId && m.teamBId === teamBId) ||
            (m.teamAId === teamBId && m.teamBId === teamAId)))
    );

    if (existing) {
      const flipped = existing.teamAId === teamBId && existing.teamBId === teamAId;
      existing.pandascoreId = psMatch.id;
      existing.format = mapFormat(psMatch.number_of_games);
      existing.status = status;
      existing.locked = locked;
      existing.scoreA = flipped ? (resB?.score ?? null) : (resA?.score ?? null);
      existing.scoreB = flipped ? (resA?.score ?? null) : (resB?.score ?? null);
      existing.winnerId = winnerId;
      existing.scheduledAt = psMatch.scheduled_at ?? existing.scheduledAt;
      if (mapScores.length > 0) {
        existing.mapScores = flipped
          ? mapScores.map((g) => ({ map: g.map, scoreA: g.scoreB, scoreB: g.scoreA }))
          : mapScores;
      }

      // Auto-advance Playoff bracket winners into downstream slots
      if (stage.type === 'playoffs' && locked && winnerId && existing.feedsInto) {
        const nextMatch = stage.matches.find((m) => m.id === existing.feedsInto.matchId);
        if (nextMatch) {
          if (existing.feedsInto.slot === 'A') nextMatch.teamAId = winnerId;
          else nextMatch.teamBId = winnerId;
        }
      }
      updatedCount += 1;
    } else if (stage.type === 'swiss' && teamAId && teamBId) {
      stage.matches.push({
        id: `${stageId}-ps-${psMatch.id}`,
        pandascoreId: psMatch.id,
        stageId,
        round: 1,
        bucket: '0-0',
        format: mapFormat(psMatch.number_of_games),
        teamAId,
        teamBId,
        scoreA: resA?.score ?? null,
        scoreB: resB?.score ?? null,
        mapScores: mapScores.length > 0 ? mapScores : undefined,
        winnerId,
        status,
        locked,
        scheduledAt: psMatch.scheduled_at ?? undefined,
      });
      updatedCount += 1;
    }
  }

  // Recompute stage statuses automatically
  for (const stage of Object.values(tournament.stages)) {
    if (stage.matches.length === 0) continue;
    const allFinished = stage.matches.every((m) => m.status === 'finished');
    const anyStarted = stage.matches.some((m) => m.status !== 'upcoming');
    if (allFinished) stage.status = 'completed';
    else if (anyStarted) stage.status = 'active';
  }

  if (updatedCount > 0) {
    tournament.lastUpdated = new Date().toISOString();
    await fs.writeFile(DATA_PATH, `${JSON.stringify(tournament, null, 2)}\n`, 'utf8');
    console.log(`[sync:live] Synced ${updatedCount} match record(s) into pgl-singapore-2026.json.`);
  } else {
    console.log('[sync:live] No matching PandaScore updates found.');
  }
}

main().catch((err) => {
  console.error('[sync:live] Failed:', err.message);
  process.exit(1);
});