import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const ROOT = process.cwd();
const TOURNAMENT_PATH = path.join(ROOT, 'public', 'tournaments', 'pgl-singapore-2026.json');
const MAPS_PATH = path.join(ROOT, 'public', 'tournaments', 'pgl-singapore-2026-maps.json');
const ALIAS_PATH = path.join(ROOT, 'scripts', 'team-aliases.json');
const LIQUIPEDIA_API = 'https://liquipedia.net/counterstrike/api.php';
const USER_AGENT =
  'COINOP-CS2-Simulator/2.0 (https://github.com/R3ST4RTED/coinop; contact@coinop.local)';

const REQUEST_DELAY_MS = 2500;
let lastRequestTs = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanWikiTeamName(value) {
  return String(value ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b20\d{2}\b/g, ' ')
    .trim();
}

function normalizeKey(value) {
  return cleanWikiTeamName(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stripOrgWords(value) {
  return normalizeKey(value)
    .replace(/^the\s+/i, '')
    .replace(/\b(team|esports|gaming|clan|club|cs|cs2|csgo|go|gg|male)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeCompact(value) {
  return stripOrgWords(value).replace(/[^a-z0-9]/g, '');
}

function normalizeMapName(raw) {
  const key = normalizeKey(raw).replace(/^de\s+/, '');
  const mapDict = {
    ancient: 'Ancient',
    anubis: 'Anubis',
    cache: 'Cache',
    'dust 2': 'Dust2',
    'dust ii': 'Dust2',
    dust2: 'Dust2',
    inferno: 'Inferno',
    mirage: 'Mirage',
    nuke: 'Nuke',
    overpass: 'Overpass',
    train: 'Train',
    vertigo: 'Vertigo',
  };
  return mapDict[key] ?? null;
}

function isEligibleTournamentTitle(title, year) {
  const t = String(title ?? '').trim();
  if (!t || !t.includes(String(year))) return false;
  const lower = t.toLowerCase();
  const excluded = [
    'qualifier',
    'showmatch',
    'show match',
    'academy',
    'female',
    'impact',
    'women',
    'open',
    'closed',
    'statistics',
    'fantasy',
    'pick',
    'stickers',
    'patch',
  ];
  return !excluded.some((word) => lower.includes(word));
}

async function queryLiquipedia(params) {
  const elapsed = Date.now() - lastRequestTs;
  if (elapsed < REQUEST_DELAY_MS) {
    await sleep(REQUEST_DELAY_MS - elapsed);
  }
  lastRequestTs = Date.now();

  const url = new URL(LIQUIPEDIA_API);
  url.searchParams.set('format', 'json');
  url.searchParams.set('formatversion', '2');
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, String(v));
  }

  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept-Encoding': 'gzip',
      Accept: 'application/json',
    },
  });

  if (res.status === 429) {
    console.warn('[sync:stats] Liquipedia 429 rate-limit hit; waiting 15s before retry...');
    await sleep(15000);
    lastRequestTs = Date.now();
    const retry = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Encoding': 'gzip',
        Accept: 'application/json',
      },
    });
    if (!retry.ok) throw new Error(`Liquipedia HTTP ${retry.status} after retry`);
    return retry.json();
  }

  if (!res.ok) {
    throw new Error(`Liquipedia HTTP ${res.status}`);
  }
  return res.json();
}

async function fetchWikitextBatch(titles) {
  const results = new Map();
  const BATCH = 10;

  for (let i = 0; i < titles.length; i += BATCH) {
    const chunk = titles.slice(i, i + BATCH);
    try {
      const json = await queryLiquipedia({
        action: 'query',
        prop: 'revisions',
        rvprop: 'content',
        rvslots: 'main',
        redirects: '1',
        titles: chunk.join('|'),
      });
      for (const page of json?.query?.pages ?? []) {
        if (page.missing) continue;
        const content = page.revisions?.[0]?.slots?.main?.content;
        if (content) {
          results.set(page.title, content);
        }
      }
    } catch (err) {
      console.warn(`[sync:stats] Batch fetch failed (${err.message}); continuing...`);
    }
  }
  return results;
}

function extractSubpagesFromWikitext(rootTitle, wikitext) {
  const subpages = new Set();
  const rootUnderscore = rootTitle.replace(/ /g, '_');
  const rootSpace = rootTitle.replace(/_/g, ' ');
  const cleaned = wikitext.replace(/<!--[\s\S]*?-->/g, '');

  const maybeAdd = (rawTarget) => {
    const norm = String(rawTarget || '')
      .trim()
      .replace(/^:+/, '')
      .replace(/ /g, '_');
    if (!norm || norm.includes(':')) return;
    const lower = norm.toLowerCase();
    if (
      lower.includes('qualifier') ||
      lower.includes('statistics') ||
      lower.includes('sticker') ||
      lower.includes('showmatch')
    ) {
      return;
    }
    subpages.add(norm);
  };

  const relRegex = /(?:\{\{|\[\[)\s*\/([^|}\]#\n]+?)(?:\s*[|}\]#])/g;
  let m;
  while ((m = relRegex.exec(cleaned)) !== null) {
    const sub = m[1].trim().replace(/ /g, '_');
    if (sub) maybeAdd(`${rootUnderscore}/${sub}`);
  }

  const fullRegex = /(?:\{\{:?|\[\[)\s*([^|}\]#\n]+?\/[^|}\]#\n]+?)(?:\s*[|}\]#])/g;
  while ((m = fullRegex.exec(cleaned)) !== null) {
    const raw = m[1].trim();
    if (raw.startsWith(`${rootSpace}/`) || raw.startsWith(`${rootUnderscore}/`)) {
      maybeAdd(raw);
    }
  }

  const tabRegex = /\|\s*link\d*\s*=\s*([^|}\n#]+)/gi;
  while ((m = tabRegex.exec(cleaned)) !== null) {
    const raw = m[1].trim();
    if (
      raw.includes('/') &&
      (raw.toLowerCase().startsWith(`${rootSpace.toLowerCase()}/`) ||
        raw.toLowerCase().startsWith(`${rootUnderscore.toLowerCase()}/`))
    ) {
      maybeAdd(raw);
    }
  }

  return Array.from(subpages);
}

function extractTemplates(wikitext, templateName) {
  const blocks = [];
  const lower = wikitext.toLowerCase();
  const target = `{{${templateName.toLowerCase()}`;
  let idx = 0;

  while (idx < lower.length) {
    const start = lower.indexOf(target, idx);
    if (start === -1) break;

    const nextChar = lower[start + target.length];
    if (nextChar && !/[\s|}\n\r]/.test(nextChar)) {
      idx = start + target.length;
      continue;
    }

    let depth = 0;
    let pos = start;
    while (pos < wikitext.length - 1) {
      if (wikitext[pos] === '{' && wikitext[pos + 1] === '{') {
        depth += 1;
        pos += 2;
      } else if (wikitext[pos] === '}' && wikitext[pos + 1] === '}') {
        depth -= 1;
        pos += 2;
        if (depth === 0) break;
      } else {
        pos += 1;
      }
    }

    if (depth === 0) {
      blocks.push(wikitext.slice(start, pos));
      idx = pos;
    } else {
      idx = start + target.length;
    }
  }
  return blocks;
}

function parseTemplateParams(block) {
  const inner = block.slice(2, -2);
  const parts = [];
  let depthCurly = 0;
  let depthSquare = 0;
  let current = '';

  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    const next = inner[i + 1];

    if (ch === '{' && next === '{') {
      depthCurly += 1;
      current += '{{';
      i += 1;
      continue;
    }
    if (ch === '}' && next === '}') {
      depthCurly = Math.max(0, depthCurly - 1);
      current += '}}';
      i += 1;
      continue;
    }
    if (ch === '[' && next === '[') {
      depthSquare += 1;
      current += '[[';
      i += 1;
      continue;
    }
    if (ch === ']' && next === ']') {
      depthSquare = Math.max(0, depthSquare - 1);
      current += ']]';
      i += 1;
      continue;
    }

    if (ch === '|' && depthCurly === 0 && depthSquare === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);

  const params = {};
  let positional = 1;
  for (let i = 1; i < parts.length; i += 1) {
    const seg = parts[i];
    const eqIdx = seg.indexOf('=');
    if (eqIdx !== -1 && !seg.slice(0, eqIdx).includes('{')) {
      const key = seg.slice(0, eqIdx).trim().toLowerCase();
      const val = seg.slice(eqIdx + 1).trim();
      params[key] = val;
    } else {
      params[String(positional)] = seg.trim();
      positional += 1;
    }
  }
  return params;
}

function extractOpponentName(rawVal) {
  if (!rawVal) return null;
  const trimmed = rawVal.replace(/<!--[\s\S]*?-->/g, '').trim();
  if (trimmed.startsWith('{{')) {
    const p = parseTemplateParams(trimmed);
    return p['1'] || p.team || p.template || p.name || null;
  }
  return trimmed.replace(/\[\[|\]\]/g, '').trim() || null;
}

function buildTeamResolver(tournamentTeams, aliasRaw) {
  const exact = new Map();
  const stripped = new Map();
  const compact = new Map();

  const registerKey = (raw, teamId) => {
    const n = normalizeKey(raw);
    if (n) exact.set(n, teamId);
    const s = stripOrgWords(raw);
    if (s) stripped.set(s, teamId);
    const c = normalizeCompact(raw);
    if (c) compact.set(c, teamId);
  };

  for (const [id, team] of Object.entries(tournamentTeams)) {
    registerKey(id, id);
    registerKey(team.name, id);
    registerKey(team.shortName, id);
  }

  for (let pass = 0; pass < 3; pass += 1) {
    for (const [aliasKey, canonicalName] of Object.entries(aliasRaw)) {
      if (typeof canonicalName !== 'string') continue;
      const hitId =
        exact.get(normalizeKey(aliasKey)) ??
        exact.get(normalizeKey(canonicalName)) ??
        stripped.get(stripOrgWords(aliasKey)) ??
        stripped.get(stripOrgWords(canonicalName)) ??
        compact.get(normalizeCompact(aliasKey)) ??
        compact.get(normalizeCompact(canonicalName)) ??
        null;

      if (hitId) {
        registerKey(aliasKey, hitId);
        registerKey(canonicalName, hitId);
      }
    }
  }

  return (rawName) => {
    if (!rawName) return null;
    const n = normalizeKey(rawName);
    if (exact.has(n)) return exact.get(n);
    const s = stripOrgWords(rawName);
    if (s && stripped.has(s)) return stripped.get(s);
    const c = normalizeCompact(rawName);
    if (c && compact.has(c)) return compact.get(c);
    return null;
  };
}

function ensureTeamPool(store, teamId) {
  if (!store[teamId]) {
    store[teamId] = {
      totalMaps: 0,
      totalVetoes: 0,
      maps: {},
    };
  }
  return store[teamId];
}

function ensureMapRecord(teamPool, mapName) {
  if (!teamPool.maps[mapName]) {
    teamPool.maps[mapName] = {
      played: 0,
      wins: 0,
      roundsFor: 0,
      roundsAgainst: 0,
      firstBans: 0,
      firstPicks: 0,
    };
  }
  return teamPool.maps[mapName];
}

function sumSideRounds(params, prefix) {
  const direct = params[`score${prefix}`];
  if (direct !== undefined && /^\d+$/.test(direct)) return Number(direct);

  // Liquipedia CS2 Match2 standard: t1ct/t1t plus overtime o1t1ct/o1t1t, o2t1ct/o2t1t, ...
  const fields = [
    `t${prefix}ct`,
    `t${prefix}t`,
    `o1t${prefix}ct`,
    `o1t${prefix}t`,
    `o2t${prefix}ct`,
    `o2t${prefix}t`,
    `o3t${prefix}ct`,
    `o3t${prefix}t`,
    `o4t${prefix}ct`,
    `o4t${prefix}t`,
    `t${prefix}otct`,
    `t${prefix}ott`,
  ];
  let sum = 0;
  let found = false;
  for (const f of fields) {
    if (params[f] !== undefined && /^\d+$/.test(params[f])) {
      sum += Number(params[f]);
      found = true;
    }
  }
  return found ? sum : null;
}

function parseMatchesFromWikitext(
  pageTitle,
  wikitext,
  resolveTeamId,
  activeSet,
  store,
  seenKeys,
  unmatchedOnMajor,
) {
  const cleaned = wikitext.replace(/<!--[\s\S]*?-->/g, '');
  const matchBlocks = extractTemplates(cleaned, 'Match');
  const isMajorPage = pageTitle.toLowerCase().includes('singapore');
  let parsedMaps = 0;

  for (const block of matchBlocks) {
    const params = parseTemplateParams(block);
    const name1 = extractOpponentName(params.opponent1);
    const name2 = extractOpponentName(params.opponent2);
    const team1 = resolveTeamId(name1);
    const team2 = resolveTeamId(name2);

    if (isMajorPage) {
      if (name1 && !team1) unmatchedOnMajor.add(name1);
      if (name2 && !team2) unmatchedOnMajor.add(name2);
    }

    if (!team1 && !team2) continue;

    const dateTag = (params.date || '').slice(0, 16);

    for (let i = 1; i <= 5; i += 1) {
      const rawMap = params[`map${i}`];
      if (!rawMap || !rawMap.startsWith('{{')) continue;

      const mp = parseTemplateParams(rawMap);
      const mapName = normalizeMapName(mp.map);
      if (!mapName || !activeSet.has(mapName)) continue;

      const r1 = sumSideRounds(mp, '1');
      const r2 = sumSideRounds(mp, '2');
      let winner = mp.winner === '1' ? 1 : mp.winner === '2' ? 2 : 0;
      if (winner === 0 && r1 !== null && r2 !== null && r1 !== r2) {
        winner = r1 > r2 ? 1 : 2;
      }
      if (winner === 0) continue;

      const dedupeKey = `map:${dateTag}:${team1 ?? name1}:${team2 ?? name2}:${mapName}:${r1 ?? ''}-${r2 ?? ''}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      if (team1) {
        const pool = ensureTeamPool(store, team1);
        const rec = ensureMapRecord(pool, mapName);
        pool.totalMaps += 1;
        rec.played += 1;
        if (winner === 1) rec.wins += 1;
        if (r1 !== null && r2 !== null) {
          rec.roundsFor += r1;
          rec.roundsAgainst += r2;
        }
      }
      if (team2) {
        const pool = ensureTeamPool(store, team2);
        const rec = ensureMapRecord(pool, mapName);
        pool.totalMaps += 1;
        rec.played += 1;
        if (winner === 2) rec.wins += 1;
        if (r1 !== null && r2 !== null) {
          rec.roundsFor += r2;
          rec.roundsAgainst += r1;
        }
      }
      parsedMaps += 1;
    }
  }

  return parsedMaps;
}

async function discoverRecentTournamentPages(year) {
  const discovered = new Set();

  for (const srsearch of [`PGL ${year}`, `IEM ${year}`, `BLAST ${year}`]) {
    try {
      const json = await queryLiquipedia({
        action: 'query',
        list: 'search',
        srnamespace: '0',
        srlimit: '12',
        srsearch,
      });
      for (const h of json?.query?.search ?? []) {
        if (isEligibleTournamentTitle(h.title, year)) {
          discovered.add(h.title.replace(/ /g, '_'));
        }
      }
    } catch (err) {
      console.warn(`[sync:stats] Search "${srsearch}" failed: ${err.message}`);
    }
  }

  for (const cat of ['Category:S-Tier_Tournaments', 'Category:A-Tier_Tournaments']) {
    try {
      const json = await queryLiquipedia({
        action: 'query',
        list: 'categorymembers',
        cmtitle: cat,
        cmnamespace: '0',
        cmsort: 'timestamp',
        cmdir: 'desc',
        cmlimit: '40',
      });
      const members = json?.query?.categorymembers ?? [];
      let added = 0;
      for (const m of members) {
        if (isEligibleTournamentTitle(m.title, year)) {
          discovered.add(m.title.replace(/ /g, '_'));
          added += 1;
        }
      }
      console.log(`[sync:stats] ${cat}: ${members.length} recent entries, ${added} matched ${year}.`);
    } catch (err) {
      console.warn(`[sync:stats] Failed querying ${cat}: ${err.message}`);
    }
  }

  return Array.from(discovered).slice(0, 20);
}

async function main() {
  const tournament = JSON.parse(await fs.readFile(TOURNAMENT_PATH, 'utf8'));
  const mapsConfig = JSON.parse(await fs.readFile(MAPS_PATH, 'utf8'));
  const aliasRaw = JSON.parse(await fs.readFile(ALIAS_PATH, 'utf8'));

  const teamIds = Object.keys(tournament.teams ?? {});
  const teamCount = teamIds.length;
  if (teamCount === 0) {
    console.warn('[sync:stats] No teams found in pgl-singapore-2026.json yet. Run npm run sync:live first.');
    return;
  }

  const activeMapPool =
    Array.isArray(mapsConfig.activeMapPool) && mapsConfig.activeMapPool.length === 7
      ? mapsConfig.activeMapPool
      : ['Ancient', 'Anubis', 'Cache', 'Dust2', 'Inferno', 'Mirage', 'Nuke'];
  const activeSet = new Set(activeMapPool);
  const resolveTeamId = buildTeamResolver(tournament.teams, aliasRaw);

  const year = String(tournament.activeWindow?.startDate || '2026').slice(0, 4);
  const explicitPages = Array.isArray(mapsConfig.liquipediaPages) ? mapsConfig.liquipediaPages : [];
  const discoveredRoots = await discoverRecentTournamentPages(year);
  const rootPages = Array.from(new Set([...explicitPages, ...discoveredRoots]));

  console.log(`[sync:stats] Fetching ${rootPages.length} tournament page(s) from Liquipedia...`);

  const rootContents = await fetchWikitextBatch(rootPages);
  const subpageSet = new Set();

  for (const [title, content] of rootContents.entries()) {
    for (const sub of extractSubpagesFromWikitext(title, content)) {
      if (!rootContents.has(sub.replace(/_/g, ' ')) && !rootPages.includes(sub)) {
        subpageSet.add(sub);
      }
    }
  }

  const subpages = Array.from(subpageSet).slice(0, 60);
  if (subpages.length > 0) {
    console.log(`[sync:stats] Fetching ${subpages.length} linked/tabbed match subpage(s)...`);
  }
  const subContents = subpages.length > 0 ? await fetchWikitextBatch(subpages) : new Map();

  const store = {};
  const seenKeys = new Set();
  const unmatchedOnMajor = new Set();
  let totalMaps = 0;

  for (const [title, content] of [...rootContents.entries(), ...subContents.entries()]) {
    totalMaps += parseMatchesFromWikitext(
      title,
      content,
      resolveTeamId,
      activeSet,
      store,
      seenKeys,
      unmatchedOnMajor,
    );
  }

  for (const stage of Object.values(tournament.stages ?? {})) {
    for (const match of stage.matches ?? []) {
      if (!match.locked || !match.teamAId || !match.teamBId || !Array.isArray(match.mapScores)) {
        continue;
      }
      for (const ms of match.mapScores) {
        const mapName = normalizeMapName(ms.map);
        if (!mapName || !activeSet.has(mapName)) continue;
        const key = `local:${match.id}:${mapName}:${ms.scoreA}-${ms.scoreB}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const aWon = ms.scoreA > ms.scoreB;
        const poolA = ensureTeamPool(store, match.teamAId);
        const recA = ensureMapRecord(poolA, mapName);
        poolA.totalMaps += 1;
        recA.played += 1;
        if (aWon) recA.wins += 1;
        recA.roundsFor += ms.scoreA;
        recA.roundsAgainst += ms.scoreB;

        const poolB = ensureTeamPool(store, match.teamBId);
        const recB = ensureMapRecord(poolB, mapName);
        poolB.totalMaps += 1;
        recB.played += 1;
        if (!aWon) recB.wins += 1;
        recB.roundsFor += ms.scoreB;
        recB.roundsAgainst += ms.scoreA;
        totalMaps += 1;
      }
    }
  }

  const coveredTeams = Object.keys(store).length;
  const missingTeams = teamIds
    .filter((id) => !store[id])
    .map((id) => `${id} (${tournament.teams[id]?.name})`);

  if (coveredTeams === 0) {
    console.warn(
      '[sync:stats] No map records extracted from Liquipedia; preserving existing pgl-singapore-2026-maps.json.',
    );
    return;
  }

  const output = {
    tournamentId: tournament.id,
    lastUpdated: new Date().toISOString(),
    source: 'Liquipedia Counter-Strike (CC-BY-SA 3.0)',
    activeMapPool,
    liquipediaPages: explicitPages,
    teams: store,
  };

  await fs.writeFile(MAPS_PATH, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(
    `[sync:stats] Saved ${totalMaps} map result(s) covering ${coveredTeams}/${teamCount} teams (permabans inferred from play frequency).`,
  );
  if (missingTeams.length > 0) {
    console.log(`[sync:stats] Missing map stats for: ${missingTeams.join(', ')}`);
  }
  if (unmatchedOnMajor.size > 0) {
    console.log(
      `[sync:stats] Unmatched Major TeamOpponent names: ${Array.from(unmatchedOnMajor).join(', ')}`,
    );
  }
}

main().catch((err) => {
  console.error('[sync:stats] Failed:', err.message);
  process.exit(1);
});