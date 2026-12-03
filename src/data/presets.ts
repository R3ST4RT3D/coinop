import {
    DEFAULT_MAP_POOL,
    STAGE_3_FORMAT,
    type MapName,
    type PickEmCard,
    type StageFormatConfig,
    type TeamProfile,
  } from '../engine/types';
  
  export interface TournamentPreset {
    id: string;
    name: string;
    stageLabel: string;
    formatConfig: StageFormatConfig;
    mapPool: readonly MapName[];
    teams: TeamProfile[];
    defaultCard: PickEmCard;
    /** Optional real-world Round 1 winners ("TeamA::TeamB" -> winnerId) for Live Mode testing */
    liveRound1Winners?: Record<string, string>;
  }
  
  export const PGL_SINGAPORE_2026_STAGE3: TournamentPreset = {
    id: 'pgl-singapore-2026-stage3',
    name: 'PGL Major Singapore 2026',
    stageLabel: 'Stage 3 — All BO3 Swiss',
    formatConfig: STAGE_3_FORMAT,
    mapPool: DEFAULT_MAP_POOL,
    teams: [
      // Seeds 1–8: Direct VRS Stage 3 Invites
      {
        id: 'MOUZ',
        name: 'MOUZ',
        badge: { tag: 'MOUZ', primary: '#ef4444', accent: '#18181b' },
        initialSeed: 1,
        fundamentalRating: 1905,
        marketRating: 1890,
        mapOffsets: { Nuke: 55, Mirage: 45, Ancient: 25, Inferno: 20, Anubis: -110 },
      },
      {
        id: 'VIT',
        name: 'Team Vitality',
        badge: { tag: 'VIT', primary: '#facc15', accent: '#111827' },
        initialSeed: 2,
        fundamentalRating: 1915,
        marketRating: 1935,
        mapOffsets: { Dust2: 65, Mirage: 55, Inferno: 40, Nuke: 25, Ancient: -130 },
      },
      {
        id: 'FUR',
        name: 'FURIA',
        badge: { tag: 'FUR', primary: '#e2e8f0', accent: '#09090b' },
        initialSeed: 3,
        fundamentalRating: 1925,
        marketRating: 1915,
        mapOffsets: { Nuke: 60, Dust2: 50, Mirage: 40, Inferno: 25, Anubis: -95 },
      },
      {
        id: 'AUR',
        name: 'Aurora Gaming',
        badge: { tag: 'AUR', primary: '#38bdf8', accent: '#0c4a6e' },
        initialSeed: 4,
        fundamentalRating: 1825,
        marketRating: 1805,
        mapOffsets: { Anubis: 55, Mirage: 40, Dust2: 20, Ancient: -105 },
      },
      {
        id: 'TS',
        name: 'Team Spirit',
        badge: { tag: 'TS', primary: '#22d3ee', accent: '#0f172a' },
        initialSeed: 5,
        fundamentalRating: 1895,
        marketRating: 1920,
        mapOffsets: { Dust2: 70, Nuke: 55, Ancient: 40, Mirage: 25, Inferno: -125 },
      },
      {
        id: 'BB',
        name: 'BB Team',
        badge: { tag: 'BB', primary: '#fb923c', accent: '#1c1917' },
        initialSeed: 6,
        fundamentalRating: 1795,
        marketRating: 1775,
        mapOffsets: { Inferno: 50, Mirage: 35, Anubis: 25, Nuke: -115 },
      },
      {
        id: 'FLC',
        name: 'Team Falcons',
        badge: { tag: 'FLC', primary: '#22c55e', accent: '#052e16' },
        initialSeed: 7,
        fundamentalRating: 1875,
        marketRating: 1910,
        mapOffsets: { Cache: 65, Nuke: 55, Mirage: 35, Dust2: 25, Anubis: -110 },
      },
      {
        id: 'LEG',
        name: 'Legacy',
        badge: { tag: 'LEG', primary: '#a855f7', accent: '#1e1b4b' },
        initialSeed: 8,
        fundamentalRating: 1745,
        marketRating: 1720,
        mapOffsets: { Inferno: 45, Mirage: 35, Ancient: 20, Nuke: -120 },
      },
      // Seeds 9–16: Stage 2 Advancers
      {
        id: 'FUT',
        name: 'FUT Esports',
        badge: { tag: 'FUT', primary: '#f43f5e', accent: '#1f2937' },
        initialSeed: 9,
        fundamentalRating: 1815,
        marketRating: 1785,
        mapOffsets: { Ancient: 65, Mirage: 50, Anubis: 30, Inferno: -100 },
      },
      {
        id: 'G2',
        name: 'G2 Esports',
        badge: { tag: 'G2', primary: '#dc2626', accent: '#0a0a0a' },
        initialSeed: 10,
        fundamentalRating: 1845,
        marketRating: 1860,
        mapOffsets: { Dust2: 60, Inferno: 45, Ancient: 30, Cache: 20, Nuke: -105 },
      },
      {
        id: 'NIP',
        name: 'Ninjas in Pyjamas',
        badge: { tag: 'NIP', primary: '#84cc16', accent: '#14532d' },
        initialSeed: 11,
        fundamentalRating: 1755,
        marketRating: 1745,
        mapOffsets: { Ancient: 45, Nuke: 30, Mirage: 20, Dust2: -110 },
      },
      {
        id: '1WIN',
        name: 'The One (1win)',
        badge: { tag: '1WIN', primary: '#60a5fa', accent: '#172554' },
        initialSeed: 12,
        fundamentalRating: 1765,
        marketRating: 1730,
        mapOffsets: { Cache: 55, Anubis: 45, Dust2: 20, Inferno: -115 },
      },
      {
        id: 'AST',
        name: 'Astralis',
        badge: { tag: 'AST', primary: '#f87171', accent: '#1f2937' },
        initialSeed: 13,
        fundamentalRating: 1750,
        marketRating: 1760,
        mapOffsets: { Nuke: 45, Inferno: 35, Ancient: 25, Anubis: -115 },
      },
      {
        id: 'NEM',
        name: 'Nemiga Gaming',
        badge: { tag: 'NEM', primary: '#c084fc', accent: '#2e1065' },
        initialSeed: 14,
        fundamentalRating: 1740,
        marketRating: 1710,
        mapOffsets: { Nuke: 50, Dust2: 45, Ancient: 25, Inferno: -120 },
      },
      {
        id: '100T',
        name: '100 Thieves',
        badge: { tag: '100T', primary: '#e11d48', accent: '#09090b' },
        initialSeed: 15,
        fundamentalRating: 1730,
        marketRating: 1740,
        mapOffsets: { Mirage: 50, Dust2: 30, Cache: -40, Ancient: -115 },
      },
      {
        id: 'NAVI',
        name: 'Natus Vincere',
        badge: { tag: 'NAVI', primary: '#eab308', accent: '#09090b' },
        initialSeed: 16,
        fundamentalRating: 1850,
        marketRating: 1865,
        mapOffsets: { Mirage: 55, Ancient: 50, Inferno: 35, Nuke: 30, Cache: -105 },
      },
    ],
    defaultCard: {
      threeZero: ['FUR', 'VIT'],
      advance: ['TS', 'MOUZ', 'FLC', 'NAVI', 'G2', 'AUR'],
      zeroThree: ['100T', 'NEM'],
    },
    liveRound1Winners: {
      'MOUZ::FUT': 'FUT',
      'VIT::G2': 'G2',
      'FUR::NIP': 'FUR',
      'AUR::1WIN': '1WIN',
      'TS::AST': 'TS',
      'BB::NEM': 'NEM',
      'FLC::100T': 'FLC',
      'LEG::NAVI': 'NAVI',
    },
  };
  
  export const TOURNAMENT_PRESETS: readonly TournamentPreset[] = [
    PGL_SINGAPORE_2026_STAGE3,
  ];