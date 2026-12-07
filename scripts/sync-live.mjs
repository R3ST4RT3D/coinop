import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const ROOT = process.cwd();
const DATA_PATH = path.join(ROOT, 'public', 'tournaments', 'pgl-singapore-2026.json');
const ALIAS_PATH = path.join(ROOT, 'scripts', 'team-aliases.json');
const PANDASCORE_BASE = 'https://api.pandascore.co';
const VALVE_VRS_API =
  'https://api.github.com/repos/ValveSoftware/counter-strike_regional_standings/contents/live';
const VALVE_VRS_RAW =
  'https://raw.githubusercontent.com/ValveSoftware/counter-strike_regional_standings/main/live';

const FORCE = process.argv.includes('--force');
const REFRESH_FORM = process.argv.includes('--refresh-form');

function normalizeKey(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stripOrgWords(value) {
  return normalizeKey(value)
    .replace(/\b(team|esports|gaming|clan|club|cs|cs2|gg)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeTeamId(opponent) {
  const raw = opponent.slug || opponent.name || `team-${opponent.id}`;
  return String(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function makeShortName(opponent) {
  if (opponent.acronym && opponent.acronym.trim()) {
    return opponent.acronym.trim().toUpperCase().slice(0, 6);
  }
  const cleaned = String(opponent.name ?? '')
    .replace(/^team\s+/i, '')
    .replace(/[^a-zA-Z0-9]/g, '');
  return (cleaned.slice(0, 4) || 'TBD').toUpperCase();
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

function inferStageId(obj, configuredIds = {}) {
  const tId = obj.tournament_id ?? obj.id;
  for (const [stageId, id] of Object.entries(configuredIds)) {
    if (id && Number(id) === Number(tId)) return stageId;
  }

  const label = `${obj.tournament?.name ?? obj.name ?? ''} ${
    obj.tournament?.slug ?? obj.slug ?? ''
  }`.toLowerCase();

  if (label.includes('playoff') || label.includes('champion')) return 'playoffs';
  if (label.includes('stage 3') || label.includes('stage-3') || label.includes('legend')) {
    return 'stage3';
  }
  if (label.includes('stage 2') || label.includes('stage-2') || label.includes('elimination')) {
    return 'stage2';
  }
  if (label.includes('stage 1') || label.includes('stage-1') || label.includes('opening')) {
    return 'stage1';
  }
  return null;
}

function isExcludedMatch(psMatch) {
  if (psMatch.status === 'canceled' || psMatch.status === 'postponed') return true;
  const text = `${psMatch.name ?? ''} ${psMatch.slug ?? ''}`.toLowerCase();
  return (
    text.includes('3rd') ||
    text.includes('third place') ||
    text.includes('third-place') ||
    text.includes('showmatch') ||
    text.includes('show match') ||
    text.includes('all-star')
  );
}

function matchTimestamp(psMatch) {
  const raw =
    psMatch.begin_at ||
    psMatch.end_at ||
    psMatch.scheduled_at ||
    psMatch.original_scheduled_at;
  const ts = raw ? Date.parse(raw) : Number.MAX_SAFE_INTEGER;
  return Number.isNaN(ts) ? Number.MAX_SAFE_INTEGER : ts;
}

function extractMapScores(psMatch, teamAPandaId, teamBPandaId) {
  if (!Array.isArray(psMatch.games)) return [];
  const scores = [];
  for (const game of psMatch.games) {
    if (game.status !== 'finished') continue;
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
  const res = await fetch(`${PANDASCORE_BASE}${endpoint}`, {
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

async function fetchAllPages(baseEndpoint, token, maxPages = 6) {
  const all = [];
  const sep = baseEndpoint.includes('?') ? '&' : '?';

  for (let page = 1; page <= maxPages; page += 1) {
    const batch = await fetchPandaScore(
      `${baseEndpoint}${sep}per_page=100&page=${page}`,
      token,
    );
    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    if (batch.length < 100) break;
  }

  const byId = new Map();
  for (const item of all) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values());
}

function parseVrsMarkdown(markdown) {
  const entries = [];
  for (const line of markdown.split(/\r?\n/)) {
    const m = line.match(/^\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*([^|]+?)\s*\|/);
    if (!m) continue;
    entries.push({
      rank: Number(m[1]),
      points: Number(m[2]),
      name: m[3].trim(),
    });
  }
  return entries;
}

async function fetchValvePreMajorVrs(startDate) {
  const year = String(startDate || new Date().toISOString().slice(0, 4)).slice(0, 4);
  const ghHeaders = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'coinop-sync-live',
  };
  if (process.env.GITHUB_TOKEN) {
    ghHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  let markdownUrl = `${VALVE_VRS_RAW}/${year}/standings_global.md`;

  try {
    const dirRes = await fetch(`${VALVE_VRS_API}/${year}`, { headers: ghHeaders });
    if (dirRes.ok) {
      const files = await dirRes.json();
      if (Array.isArray(files)) {
        const dated = files
          .map((f) => {
            const match = String(f.name || '').match(
              /^standings_global_(\d{4})_(\d{2})_(\d{2})\.md$/,
            );
            if (!match || !f.download_url) return null;
            return {
              date: `${match[1]}-${match[2]}-${match[3]}`,
              url: f.download_url,
            };
          })
          .filter(Boolean)
          .sort((a, b) => a.date.localeCompare(b.date));

        const preMajor = dated.filter((f) => !startDate || f.date <= startDate);
        const chosen = preMajor[preMajor.length - 1] ?? dated[dated.length - 1];
        if (chosen) {
          markdownUrl = chosen.url;
          console.log(`[sync:live] Using Valve VRS snapshot from ${chosen.date}`);
        }
      }
    }
  } catch {
    // Fall back silently to live/<year>/standings_global.md
  }

  try {
    const rawRes = await fetch(markdownUrl);
    if (!rawRes.ok) throw new Error(`HTTP ${rawRes.status}`);
    const text = await rawRes.text();
    const entries = parseVrsMarkdown(text);
    console.log(`[sync:live] Loaded ${entries.length} Valve VRS ratings.`);
    return entries;
  } catch (err) {
    console.warn(`[sync:live] Could not fetch Valve VRS (${err.message}); using fallback ratings.`);
    return [];
  }
}

function buildVrsLookup(vrsEntries) {
  const exact = new Map();
  const stripped = new Map();

  for (const entry of vrsEntries) {
    const k1 = normalizeKey(entry.name);
    if (k1 && !exact.has(k1)) exact.set(k1, entry);

    const k2 = stripOrgWords(entry.name);
    if (k2 && !stripped.has(k2)) stripped.set(k2, entry);
  }

  return { exact, stripped };
}

function lookupVrsForTeam(opponent, vrsLookup, aliasOverrides) {
  if (!opponent) return null;
  const rawCandidates = [opponent.name, opponent.slug, opponent.acronym].filter(Boolean);
  const priorityKeys = [];
  const rawKeys = [];

  for (const c of rawCandidates) {
    const norm = normalizeKey(c);
    if (aliasOverrides.has(norm)) {
      priorityKeys.push(normalizeKey(aliasOverrides.get(norm)));
    }
    rawKeys.push(norm);
  }

  const ordered = [...priorityKeys, ...rawKeys];
  for (const key of ordered) {
    if (vrsLookup.exact.has(key)) return vrsLookup.exact.get(key);
  }
  for (const key of ordered) {
    const s = stripOrgWords(key);
    if (s && vrsLookup.stripped.has(s)) return vrsLookup.stripped.get(s);
  }
  return null;
}

/**
 * Fetches a team's finished matches during the 60 days BEFORE activeWindow.startDate
 * and calculates an opponent-VRS-adjusted, format-weighted form shift capped at +/-35 Elo.
 */
async function computePreMajor60DayForm(
  pandaTeamId,
  teamVrs,
  startDate,
  vrsLookup,
  aliasOverrides,
  token,
) {
  const endTs = Date.parse(`${startDate}T00:00:00Z`);
  if (Number.isNaN(endTs)) return { formElo: 0, matchCount: 0 };

  const startTs = endTs - 60 * 24 * 60 * 60 * 1000;
  const startIso = new Date(startTs).toISOString();
  const endIso = new Date(endTs - 1000).toISOString();

  try {
    const recent = await fetchPandaScore(
      `/csgo/matches/past?filter[opponent_id]=${pandaTeamId}&range[begin_at]=${encodeURIComponent(
        `${startIso},${endIso}`,
      )}&sort=-begin_at&per_page=25`,
      token,
    );

    if (!Array.isArray(recent) || recent.length === 0) {
      return { formElo: 0, matchCount: 0 };
    }

    let weightedResidual = 0;
    let totalWeight = 0;
    let counted = 0;

    for (const m of recent) {
      if (m.status !== 'finished' || !m.winner_id || m.forfeit) continue;
      const oppEntry = (m.opponents ?? []).find((o) => o?.opponent?.id !== pandaTeamId);
      const opponent = oppEntry?.opponent;
      if (!opponent) continue;

      const oppVrsEntry = lookupVrsForTeam(opponent, vrsLookup, aliasOverrides);
      const oppVrs = oppVrsEntry?.points ?? 1400;

      // Ignore low-tier stomps (>350 Elo below the team) that add noise rather than signal
      if (teamVrs - oppVrs > 350 && !oppVrsEntry) continue;

      const expected = 1 / (1 + Math.pow(10, (oppVrs - teamVrs) / 400));
      const actual = m.winner_id === pandaTeamId ? 1 : 0;

      const fmtWeight = m.number_of_games >= 5 ? 1.2 : m.number_of_games >= 3 ? 1.0 : 0.5;
      const matchTs = matchTimestamp(m);
      const daysAgo = Math.max(0, (endTs - matchTs) / (24 * 60 * 60 * 1000));
      // Exponential recency decay: matches 1 week ago weigh ~2x more than 55 days ago
      const recencyWeight = Math.exp(-daysAgo / 45);
      const w = fmtWeight * recencyWeight;

      weightedResidual += (actual - expected) * w;
      totalWeight += w;
      counted += 1;
    }

    if (counted === 0 || totalWeight <= 0) {
      return { formElo: 0, matchCount: 0 };
    }

    // Shrink small samples toward 0 (prior weight = 5) and cap tightly at [-35, +35]
    const shrunkMean = weightedResidual / (totalWeight + 5);
    const rawElo = Math.round(shrunkMean * 95);
    const clamped = Math.max(-35, Math.min(35, rawElo));

    return { formElo: clamped, matchCount: counted };
  } catch {
    return { formElo: 0, matchCount: 0 };
  }
}

function computeSwissOrder(matches, initialSeeds) {
  const seedRank = new Map(initialSeeds.map((id, idx) => [id, idx + 1]));
  const stats = new Map();

  for (const id of initialSeeds) {
    stats.set(id, { id, wins: 0, losses: 0, opponents: [], buchholz: 0 });
  }

  for (const m of matches) {
    if (!m.locked || !m.winnerId || !m.teamAId || !m.teamBId) continue;
    const a = stats.get(m.teamAId);
    const b = stats.get(m.teamBId);
    if (!a || !b) continue;

    a.opponents.push(m.teamBId);
    b.opponents.push(m.teamAId);
    if (m.winnerId === m.teamAId) {
      a.wins += 1;
      b.losses += 1;
    } else {
      b.wins += 1;
      a.losses += 1;
    }
  }

  for (const s of stats.values()) {
    s.buchholz = s.opponents.reduce((sum, oppId) => {
      const opp = stats.get(oppId);
      return sum + (opp ? opp.wins - opp.losses : 0);
    }, 0);
  }

  return Array.from(stats.values())
    .sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (a.losses !== b.losses) return a.losses - b.losses;
      if (b.buchholz !== a.buchholz) return b.buchholz - a.buchholz;
      return (seedRank.get(a.id) ?? 99) - (seedRank.get(b.id) ?? 99);
    })
    .map((s) => s.id);
}

function isWithinActiveWindow(windowConfig) {
  if (!windowConfig?.startDate || !windowConfig?.endDate) return true;
  const now = new Date();
  const start = new Date(`${windowConfig.startDate}T00:00:00Z`);
  const end = new Date(`${windowConfig.endDate}T23:59:59Z`);
  return now >= start && now <= end;
}

function createPlayoffSkeleton() {
  return [
    {
      id: 'po-qf1',
      stageId: 'playoffs',
      round: 1,
      bucket: 'QF1',
      format: 'BO3',
      teamAId: null,
      teamBId: null,
      scoreA: null,
      scoreB: null,
      winnerId: null,
      status: 'upcoming',
      locked: false,
      feedsInto: { matchId: 'po-sf1', slot: 'A' },
    },
    {
      id: 'po-qf2',
      stageId: 'playoffs',
      round: 1,
      bucket: 'QF2',
      format: 'BO3',
      teamAId: null,
      teamBId: null,
      scoreA: null,
      scoreB: null,
      winnerId: null,
      status: 'upcoming',
      locked: false,
      feedsInto: { matchId: 'po-sf1', slot: 'B' },
    },
    {
      id: 'po-qf3',
      stageId: 'playoffs',
      round: 1,
      bucket: 'QF3',
      format: 'BO3',
      teamAId: null,
      teamBId: null,
      scoreA: null,
      scoreB: null,
      winnerId: null,
      status: 'upcoming',
      locked: false,
      feedsInto: { matchId: 'po-sf2', slot: 'A' },
    },
    {
      id: 'po-qf4',
      stageId: 'playoffs',
      round: 1,
      bucket: 'QF4',
      format: 'BO3',
      teamAId: null,
      teamBId: null,
      scoreA: null,
      scoreB: null,
      winnerId: null,
      status: 'upcoming',
      locked: false,
      feedsInto: { matchId: 'po-sf2', slot: 'B' },
    },
    {
      id: 'po-sf1',
      stageId: 'playoffs',
      round: 2,
      bucket: 'SF1',
      format: 'BO3',
      teamAId: null,
      teamBId: null,
      scoreA: null,
      scoreB: null,
      winnerId: null,
      status: 'upcoming',
      locked: false,
      feedsInto: { matchId: 'po-gf', slot: 'A' },
    },
    {
      id: 'po-sf2',
      stageId: 'playoffs',
      round: 2,
      bucket: 'SF2',
      format: 'BO3',
      teamAId: null,
      teamBId: null,
      scoreA: null,
      scoreB: null,
      winnerId: null,
      status: 'upcoming',
      locked: false,
      feedsInto: { matchId: 'po-gf', slot: 'B' },
    },
    {
      id: 'po-gf',
      stageId: 'playoffs',
      round: 3,
      bucket: 'GF',
      format: 'BO5',
      teamAId: null,
      teamBId: null,
      scoreA: null,
      scoreB: null,
      winnerId: null,
      status: 'upcoming',
      locked: false,
    },
  ];
}

function classifyPlayoffRound(psMatch) {
  const label = `${psMatch.name ?? ''} ${psMatch.slug ?? ''}`.toLowerCase();
  if (label.includes('grand final') || psMatch.number_of_games >= 5) return 'gf';
  if (label.includes('quarter')) return 'qf';
  if (label.includes('semi')) return 'sf';
  if (label.includes('final')) return 'gf';
  return 'unknown';
}

async function main() {
  const tournament = JSON.parse(await fs.readFile(DATA_PATH, 'utf8'));

  if (!FORCE && !REFRESH_FORM && !isWithinActiveWindow(tournament.activeWindow)) {
    console.log(
      `[sync:live] Outside activeWindow (${tournament.activeWindow.startDate}..${tournament.activeWindow.endDate}). Pass --force to override.`,
    );
    return;
  }

  const token = process.env.PANDASCORE_TOKEN;
  if (!token) {
    console.error('[sync:live] Missing PANDASCORE_TOKEN environment variable.');
    process.exit(1);
  }

  const aliasRaw = JSON.parse(await fs.readFile(ALIAS_PATH, 'utf8'));
  const aliasOverrides = new Map();
  for (const [k, v] of Object.entries(aliasRaw)) {
    if (typeof v === 'string') {
      aliasOverrides.set(normalizeKey(k), v);
    }
  }

  // Preserve cached pre-Major form & manual roster penalties across 15-minute runs
  const previousTeams = tournament.teams ?? {};

  const configuredIds = tournament.pandascore?.tournamentIds ?? {};
  const tournamentIdList = Object.values(configuredIds).filter(Boolean);
  let serieId = null;

  if (tournamentIdList.length === 0 && tournament.pandascore?.seriesSlug) {
    const seriesList = await fetchPandaScore(
      `/csgo/series?search[slug]=${encodeURIComponent(tournament.pandascore.seriesSlug)}&per_page=10`,
      token,
    );
    const matchedSeries = seriesList[0];
    if (!matchedSeries) {
      console.warn(
        `[sync:live] No PandaScore series found for slug "${tournament.pandascore.seriesSlug}".`,
      );
      return;
    }
    serieId = matchedSeries.id;
  }

  const [psTournaments, psMatches, vrsEntries] = await Promise.all([
    serieId
      ? fetchPandaScore(`/csgo/tournaments?filter[serie_id]=${serieId}&per_page=50`, token)
      : Promise.resolve([]),
    tournamentIdList.length > 0
      ? fetchAllPages(
          `/csgo/matches?filter[tournament_id]=${encodeURIComponent(
            tournamentIdList.join(','),
          )}&sort=begin_at`,
          token,
        )
      : fetchAllPages(`/csgo/matches?filter[serie_id]=${serieId}&sort=begin_at`, token),
    fetchValvePreMajorVrs(tournament.activeWindow?.startDate),
  ]);

  const vrsLookup = buildVrsLookup(vrsEntries);

  const stageTournamentIds = { ...configuredIds };
  const stageTeamSets = {
    stage1: new Set(),
    stage2: new Set(),
    stage3: new Set(),
    playoffs: new Set(),
  };
  const groupedMatches = {
    stage1: [],
    stage2: [],
    stage3: [],
    playoffs: [],
  };

  const pandaIdToTeamId = new Map();
  const discoveredOpponents = new Map();

  const registerOpponent = (opp, stageId) => {
    if (!opp?.id) return null;
    let teamId = pandaIdToTeamId.get(opp.id);
    if (!teamId) {
      teamId = makeTeamId(opp);
      pandaIdToTeamId.set(opp.id, teamId);
    }
    if (!discoveredOpponents.has(teamId)) {
      discoveredOpponents.set(teamId, opp);
    } else if (opp.image_url && !discoveredOpponents.get(teamId).image_url) {
      discoveredOpponents.get(teamId).image_url = opp.image_url;
    }
    if (stageId && stageTeamSets[stageId]) {
      stageTeamSets[stageId].add(teamId);
    }
    return teamId;
  };

  for (const psT of psTournaments) {
    const stageId = inferStageId(psT, stageTournamentIds);
    if (!stageId) continue;
    stageTournamentIds[stageId] = psT.id;
    for (const team of psT.teams ?? []) {
      registerOpponent(team, stageId);
    }
  }

  for (const psMatch of psMatches) {
    if (isExcludedMatch(psMatch)) continue;
    const stageId = inferStageId(psMatch, stageTournamentIds);
    if (!stageId || !groupedMatches[stageId]) continue;

    for (const entry of psMatch.opponents ?? []) {
      if (entry?.opponent) registerOpponent(entry.opponent, stageId);
    }
    groupedMatches[stageId].push(psMatch);
  }

  // Build dynamic teams dictionary + cached 60-Day Pre-Major Form
  const dynamicTeams = {};
  const unmatchedVrs = [];
  const teamsNeedingForm = [];

  for (const [teamId, opp] of discoveredOpponents.entries()) {
    const prev = previousTeams[teamId];
    const vrs = lookupVrsForTeam(opp, vrsLookup, aliasOverrides);
    if (!vrs && vrsEntries.length > 0) {
      unmatchedVrs.push(opp.name);
    }

    let entryStage = 'stage1';
    if (stageTeamSets.stage1.has(teamId)) entryStage = 'stage1';
    else if (stageTeamSets.stage2.has(teamId)) entryStage = 'stage2';
    else entryStage = 'stage3';

    const teamObj = {
      id: teamId,
      name: opp.name || teamId.toUpperCase(),
      shortName: makeShortName(opp),
      logo: opp.image_url || undefined,
      preMajorVrs: vrs?.points ?? prev?.preMajorVrs ?? 1550,
      vrsRank: vrs?.rank ?? prev?.vrsRank ?? 99,
      entryStage,
    };

    if (typeof prev?.rosterPenaltyElo === 'number') {
      teamObj.rosterPenaltyElo = prev.rosterPenaltyElo;
    }

    if (!REFRESH_FORM && prev?.preMajorFormSyncedAt && typeof prev.preMajorFormElo === 'number') {
      teamObj.preMajorFormElo = prev.preMajorFormElo;
      teamObj.preMajorFormMatches = prev.preMajorFormMatches ?? 0;
      teamObj.preMajorFormSyncedAt = prev.preMajorFormSyncedAt;
    } else {
      teamsNeedingForm.push({ teamId, pandaTeamId: opp.id, teamObj });
    }

    dynamicTeams[teamId] = teamObj;
  }

  // Fetch 60-day pre-Major form in batches of 6 (only when missing or --refresh-form)
  if (teamsNeedingForm.length > 0 && tournament.activeWindow?.startDate) {
    console.log(
      `[sync:live] Computing 60-day pre-Major form for ${teamsNeedingForm.length} team(s)...`,
    );
    const nowIso = new Date().toISOString();
    const BATCH = 6;

    for (let i = 0; i < teamsNeedingForm.length; i += BATCH) {
      const slice = teamsNeedingForm.slice(i, i + BATCH);
      await Promise.all(
        slice.map(async ({ pandaTeamId, teamObj }) => {
          const { formElo, matchCount } = await computePreMajor60DayForm(
            pandaTeamId,
            teamObj.preMajorVrs,
            tournament.activeWindow.startDate,
            vrsLookup,
            aliasOverrides,
            token,
          );
          teamObj.preMajorFormElo = formElo;
          teamObj.preMajorFormMatches = matchCount;
          teamObj.preMajorFormSyncedAt = nowIso;
        }),
      );
    }
    console.log('[sync:live] Cached 60-day pre-Major form onto all discovered teams.');
  }

  if (unmatchedVrs.length > 0) {
    console.warn(`[sync:live] Unmatched in Valve VRS (defaulted to 1550): ${unmatchedVrs.join(', ')}`);
  }

  const sortByVrs = (ids) =>
    Array.from(ids).sort((a, b) => {
      const tA = dynamicTeams[a];
      const tB = dynamicTeams[b];
      if ((tB?.preMajorVrs ?? 0) !== (tA?.preMajorVrs ?? 0)) {
        return (tB?.preMajorVrs ?? 0) - (tA?.preMajorVrs ?? 0);
      }
      return (tA?.vrsRank ?? 99) - (tB?.vrsRank ?? 99);
    });

  // Reconstruct Swiss Stages 1, 2, 3 chronologically
  const stageFinishOrder = {};

  for (const stageId of ['stage1', 'stage2', 'stage3']) {
    const stage = tournament.stages[stageId];
    const teamSet = stageTeamSets[stageId];
    const stageMatches = groupedMatches[stageId];

    if (stageId === 'stage1') {
      stage.initialSeeds = sortByVrs(teamSet);
    } else if (stageId === 'stage2') {
      const direct = sortByVrs(Array.from(teamSet).filter((id) => !stageTeamSets.stage1.has(id)));
      const qualifiers = Array.from(teamSet).filter((id) => stageTeamSets.stage1.has(id));
      const priorOrder = stageFinishOrder.stage1 ?? [];
      qualifiers.sort((a, b) => {
        const idxA = priorOrder.indexOf(a);
        const idxB = priorOrder.indexOf(b);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        return (dynamicTeams[b]?.preMajorVrs ?? 0) - (dynamicTeams[a]?.preMajorVrs ?? 0);
      });
      stage.directInviteIds = direct;
      stage.initialSeeds = [...direct, ...qualifiers];
    } else if (stageId === 'stage3') {
      const direct = sortByVrs(
        Array.from(teamSet).filter(
          (id) => !stageTeamSets.stage1.has(id) && !stageTeamSets.stage2.has(id),
        ),
      );
      const qualifiers = Array.from(teamSet).filter(
        (id) => stageTeamSets.stage1.has(id) || stageTeamSets.stage2.has(id),
      );
      const priorOrder = stageFinishOrder.stage2 ?? [];
      qualifiers.sort((a, b) => {
        const idxA = priorOrder.indexOf(a);
        const idxB = priorOrder.indexOf(b);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        return (dynamicTeams[b]?.preMajorVrs ?? 0) - (dynamicTeams[a]?.preMajorVrs ?? 0);
      });
      stage.directInviteIds = direct;
      stage.initialSeeds = [...direct, ...qualifiers];
    }

    stageMatches.sort((a, b) => {
      const finA = a.status === 'finished' ? 0 : 1;
      const finB = b.status === 'finished' ? 0 : 1;
      if (finA !== finB) return finA - finB;
      const diff = matchTimestamp(a) - matchTimestamp(b);
      return diff !== 0 ? diff : a.id - b.id;
    });

    const records = new Map();
    const getRec = (id) => {
      if (!records.has(id)) records.set(id, { wins: 0, losses: 0 });
      return records.get(id);
    };

    const rebuilt = [];
    for (const psMatch of stageMatches) {
      const oppA = psMatch.opponents?.[0]?.opponent ?? null;
      const oppB = psMatch.opponents?.[1]?.opponent ?? null;
      const teamAId = oppA ? pandaIdToTeamId.get(oppA.id) : null;
      const teamBId = oppB ? pandaIdToTeamId.get(oppB.id) : null;

      if (!teamAId || !teamBId || teamAId === teamBId) continue;

      const recA = getRec(teamAId);
      const recB = getRec(teamBId);
      if (recA.wins >= 3 || recA.losses >= 3 || recB.wins >= 3 || recB.losses >= 3) {
        continue;
      }

      const round = Math.min(5, Math.max(recA.wins + recA.losses, recB.wins + recB.losses) + 1);
      const bucket = `${recA.wins}-${recA.losses}`;
      const status = mapStatus(psMatch.status);
      const locked = status === 'finished';

      const resA = psMatch.results?.find((r) => r.team_id === oppA?.id);
      const resB = psMatch.results?.find((r) => r.team_id === oppB?.id);

      let winnerId = null;
      if (locked && psMatch.winner_id) {
        if (psMatch.winner_id === oppA?.id) winnerId = teamAId;
        else if (psMatch.winner_id === oppB?.id) winnerId = teamBId;
      }

      const mapScores = extractMapScores(psMatch, oppA?.id, oppB?.id);

      rebuilt.push({
        id: `${stageId}-r${round}-${teamAId}-vs-${teamBId}`,
        pandascoreId: psMatch.id,
        stageId,
        round,
        bucket,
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

      if (locked && winnerId) {
        if (winnerId === teamAId) {
          recA.wins += 1;
          recB.losses += 1;
        } else {
          recB.wins += 1;
          recA.losses += 1;
        }
      }
    }

    stage.matches = rebuilt;
    stageFinishOrder[stageId] = computeSwissOrder(rebuilt, stage.initialSeeds);

    const byRound = [1, 2, 3, 4, 5]
      .map((r) => `R${r}:${rebuilt.filter((m) => m.round === r).length}`)
      .join(' ');
    console.log(
      `[sync:live] ${stage.name}: ${stage.initialSeeds.length} teams, ${rebuilt.length} matches (${byRound})`,
    );
  }

  // Build Playoff bracket dynamically
  const playoffs = tournament.stages.playoffs;
  const poMatches = groupedMatches.playoffs.slice().sort((a, b) => {
    const diff = matchTimestamp(a) - matchTimestamp(b);
    return diff !== 0 ? diff : a.id - b.id;
  });

  const poPrior = stageFinishOrder.stage3 ?? [];
  playoffs.initialSeeds = Array.from(stageTeamSets.playoffs).sort((a, b) => {
    const idxA = poPrior.indexOf(a);
    const idxB = poPrior.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    return (dynamicTeams[b]?.preMajorVrs ?? 0) - (dynamicTeams[a]?.preMajorVrs ?? 0);
  });

  const qfList = [];
  const sfList = [];
  const gfList = [];
  const unknownList = [];

  for (const m of poMatches) {
    const kind = classifyPlayoffRound(m);
    if (kind === 'qf') qfList.push(m);
    else if (kind === 'sf') sfList.push(m);
    else if (kind === 'gf') gfList.push(m);
    else unknownList.push(m);
  }

  for (const m of unknownList) {
    if (qfList.length < 4) qfList.push(m);
    else if (sfList.length < 2) sfList.push(m);
    else if (gfList.length < 1) gfList.push(m);
  }

  const skeleton = createPlayoffSkeleton();
  const byId = new Map(skeleton.map((m) => [m.id, m]));

  const hydrateSlot = (slot, psMatch) => {
    if (!slot || !psMatch) return;
    const oppA = psMatch.opponents?.[0]?.opponent ?? null;
    const oppB = psMatch.opponents?.[1]?.opponent ?? null;
    const teamAId = oppA ? pandaIdToTeamId.get(oppA.id) ?? null : null;
    const teamBId = oppB ? pandaIdToTeamId.get(oppB.id) ?? null : null;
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

    slot.pandascoreId = psMatch.id;
    slot.format = mapFormat(psMatch.number_of_games);
    slot.teamAId = teamAId;
    slot.teamBId = teamBId;
    slot.scoreA = resA?.score ?? null;
    slot.scoreB = resB?.score ?? null;
    slot.mapScores = mapScores.length > 0 ? mapScores : undefined;
    slot.winnerId = winnerId;
    slot.status = status;
    slot.locked = locked;
    slot.scheduledAt = psMatch.scheduled_at ?? undefined;
  };

  ['po-qf1', 'po-qf2', 'po-qf3', 'po-qf4'].forEach((id, idx) =>
    hydrateSlot(byId.get(id), qfList[idx]),
  );
  ['po-sf1', 'po-sf2'].forEach((id, idx) => hydrateSlot(byId.get(id), sfList[idx]));
  hydrateSlot(byId.get('po-gf'), gfList[0]);

  for (const slot of skeleton) {
    if (slot.locked && slot.winnerId && slot.feedsInto) {
      const next = byId.get(slot.feedsInto.matchId);
      if (next) {
        if (slot.feedsInto.slot === 'A' && !next.teamAId) next.teamAId = slot.winnerId;
        if (slot.feedsInto.slot === 'B' && !next.teamBId) next.teamBId = slot.winnerId;
      }
    }
  }

  playoffs.matches = skeleton;
  console.log(
    `[sync:live] Playoffs: ${playoffs.initialSeeds.length} teams, ${poMatches.length} synced match(es).`,
  );

  for (const stage of Object.values(tournament.stages)) {
    const playedOrScheduled = stage.matches.filter((m) => m.teamAId && m.teamBId);
    if (playedOrScheduled.length === 0) {
      stage.status = 'upcoming';
      continue;
    }
    const allFinished =
      stage.type === 'swiss'
        ? stage.matches.length >= 33 && stage.matches.every((m) => m.status === 'finished')
        : stage.matches.every((m) => m.status === 'finished');
    const anyStarted = playedOrScheduled.some((m) => m.status !== 'upcoming');

    if (allFinished) stage.status = 'completed';
    else if (anyStarted || stage.type === 'playoffs') stage.status = 'active';
    else stage.status = 'upcoming';
  }

  tournament.teams = dynamicTeams;
  tournament.pandascore = {
    ...(tournament.pandascore ?? {}),
    tournamentIds: stageTournamentIds,
  };
  tournament.lastUpdated = new Date().toISOString();

  await fs.writeFile(DATA_PATH, `${JSON.stringify(tournament, null, 2)}\n`, 'utf8');
  console.log(
    `[sync:live] Saved ${Object.keys(dynamicTeams).length} dynamically discovered teams to pgl-singapore-2026.json.`,
  );
}

main().catch((err) => {
  console.error('[sync:live] Failed:', err.message);
  process.exit(1);
});