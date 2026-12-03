import fs from 'node:fs/promises';
import path from 'node:path';

const LIQUIPEDIA_API =
  'https://liquipedia.net/counterstrike/api.php?action=parse&page=PGL/2026/Singapore/Stage_3&prop=text&format=json';
const TARGET_JSON = path.resolve('public/tournaments/pgl-singapore-2026-stage3.json');

const NAME_TO_ID = {
  mouz: 'MOUZ',
  vitality: 'VIT',
  'team vitality': 'VIT',
  furia: 'FUR',
  aurora: 'AUR',
  'aurora gaming': 'AUR',
  spirit: 'TS',
  'team spirit': 'TS',
  'bb team': 'BB',
  betboom: 'BB',
  'betboom team': 'BB',
  falcons: 'FLC',
  'team falcons': 'FLC',
  legacy: 'LEG',
  fut: 'FUT',
  'fut esports': 'FUT',
  g2: 'G2',
  'g2 esports': 'G2',
  'ninjas in pyjamas': 'NIP',
  nip: 'NIP',
  '1win': '1WIN',
  'the one': '1WIN',
  astralis: 'AST',
  nemiga: 'NEM',
  'nemiga gaming': 'NEM',
  '100 thieves': '100T',
  'natus vincere': 'NAVI',
  navi: 'NAVI',
};

function normalizeTeamId(raw) {
  const cleaned = raw.replace(/<[^>]+>/g, '').trim().toLowerCase();
  return NAME_TO_ID[cleaned] ?? null;
}

async function syncLiveResults() {
  console.log(`Fetching live stage matches from Liquipedia API...`);
  const res = await fetch(LIQUIPEDIA_API, {
    headers: {
      'User-Agent': 'COINOP-PickEm-Simulator/1.0 (https://github.com/rudramishra/coinop)',
      'Accept-Encoding': 'gzip',
    },
  });

  if (!res.ok) {
    throw new Error(`Liquipedia API returned ${res.status} ${res.statusText}`);
  }

  const json = await res.json();
  const html = json?.parse?.text?.['*'];
  if (!html) {
    throw new Error('Could not find parsed HTML in Liquipedia response.');
  }

  // Extract completed match blocks (brkts-match-info / opponent-win markers)
  const matchBlocks = html.split(/class="brkts-match\b/g).slice(1);
  const completedPairs = [];

  for (const block of matchBlocks) {
    const opponents = [...block.matchAll(/class="brkts-opponent-entry([^"]*)"[\s\S]*?aria-label="([^"]+)"/g)];
    if (opponents.length < 2) continue;

    const idA = normalizeTeamId(opponents[0][2]);
    const idB = normalizeTeamId(opponents[1][2]);
    if (!idA || !idB || idA === idB) continue;

    const aWon = opponents[0][1].includes('brkts-opponent-win');
    const bWon = opponents[1][1].includes('brkts-opponent-win');
    if (!aWon && !bWon) continue;

    completedPairs.push({
      teamAId: idA,
      teamBId: idB,
      winnerId: aWon ? idA : idB,
    });
  }

  const raw = await fs.readFile(TARGET_JSON, 'utf8');
  const tournament = JSON.parse(raw);

  // Bucket sequential completed matches into Swiss rounds (8 matches in R1-R3, 6 in R4, 3 in R5)
  const roundSizes = [8, 8, 8, 6, 3];
  const completedRounds = {};
  let cursor = 0;

  for (let r = 0; r < roundSizes.length && cursor < completedPairs.length; r++) {
    const slice = completedPairs.slice(cursor, cursor + roundSizes[r]);
    if (slice.length === 0) break;
    const roundMap = {};
    for (const m of slice) {
      roundMap[`${m.teamAId}::${m.teamBId}`] = m.winnerId;
    }
    completedRounds[String(r + 1)] = roundMap;
    cursor += roundSizes[r];
  }

  tournament.completedRounds = completedRounds;
  await fs.writeFile(TARGET_JSON, `${JSON.stringify(tournament, null, 2)}\n`, 'utf8');
  console.log(
    `Synced ${completedPairs.length} completed matches across ${Object.keys(completedRounds).length} round(s) into ${TARGET_JSON}`,
  );
}

syncLiveResults().catch((err) => {
  console.error('Live sync failed:', err.message);
  process.exit(1);
});