import {
    DEFAULT_ENGINE_CONFIG,
    resolveEngineConfig,
    type PartialEngineConfig,
  } from './config';
  import type {
    MapName,
    MapRecord,
    MatchFormat,
    TeamProfile,
    VetoResult,
    VetoStep,
  } from './types';
  
  /**
   * Converts raw map W-L records into relative Elo offsets using Empirical Bayes
   * shrinkage toward 50% (pulling small-sample maps toward 0).
   */
  export function computeMapOffsetsFromRecords(
    records: Partial<Record<MapName, MapRecord>>,
    config?: PartialEngineConfig,
  ): Record<MapName, number> {
    const cfg = resolveEngineConfig(config);
    const offsets: Record<MapName, number> = {};
  
    for (const [map, rec] of Object.entries(records)) {
      if (!rec) continue;
      const total = rec.wins + rec.losses;
      const shrunkWinRate = (rec.wins + cfg.mapShrinkagePrior * 0.5) / (total + cfg.mapShrinkagePrior);
      offsets[map] = (shrunkWinRate - 0.5) * 2 * cfg.mapOffsetScale;
    }
  
    return offsets;
  }
  
  export function getEffectiveMapRating(
    team: TeamProfile,
    map: MapName,
    model: 'market' | 'fundamental' = 'fundamental',
    formShock = 0,
    config?: PartialEngineConfig,
  ): number {
    const base = model === 'market' ? team.marketRating : team.fundamentalRating;
    const standIn = team.standInPenalty ?? 0;
    const gutOffset = team.formOffset ?? 0;
  
    let mapDelta = team.mapOffsets[map];
    if (mapDelta === undefined && team.mapRecords?.[map]) {
      const derived = computeMapOffsetsFromRecords({ [map]: team.mapRecords[map] }, config);
      mapDelta = derived[map] ?? 0;
    }
  
    return base + gutOffset + formShock - standIn + (mapDelta ?? 0);
  }
  
  export function eloWinProbability(
    rating1: number,
    rating2: number,
    eloScale = DEFAULT_ENGINE_CONFIG.eloScale,
  ): number {
    const diff = rating1 - rating2;
    return 1 / (1 + Math.pow(10, -diff / eloScale));
  }
  
  export function exactSeriesWinProbability(mapWinProbs: number[]): number {
    const n = mapWinProbs.length;
    if (n === 1) return mapWinProbs[0];
  
    if (n === 3) {
      const [p1, p2, p3] = mapWinProbs;
      return p1 * p2 + (p1 * (1 - p2) + (1 - p1) * p2) * p3;
    }
  
    const needed = Math.floor(n / 2) + 1;
    let dp = new Array<number>(n + 1).fill(0);
    dp[0] = 1;
  
    for (const p of mapWinProbs) {
      const next = new Array<number>(n + 1).fill(0);
      for (let wins = 0; wins < n; wins++) {
        if (dp[wins] === 0) continue;
        next[wins] += dp[wins] * (1 - p);
        next[wins + 1] += dp[wins] * p;
      }
      dp = next;
    }
  
    let total = 0;
    for (let w = needed; w <= n; w++) {
      total += dp[w];
    }
    return total;
  }
  
  interface VetoActionSpec {
    actor: 'A' | 'B';
    action: 'ban' | 'pick';
  }
  
  const VETO_SEQUENCES: Record<MatchFormat, readonly VetoActionSpec[]> = {
    bo1: [
      { actor: 'A', action: 'ban' },
      { actor: 'A', action: 'ban' },
      { actor: 'B', action: 'ban' },
      { actor: 'B', action: 'ban' },
      { actor: 'B', action: 'ban' },
      { actor: 'A', action: 'ban' },
    ],
    bo3: [
      { actor: 'A', action: 'ban' },
      { actor: 'B', action: 'ban' },
      { actor: 'A', action: 'pick' },
      { actor: 'B', action: 'pick' },
      { actor: 'A', action: 'ban' },
      { actor: 'B', action: 'ban' },
    ],
    bo5: [
      { actor: 'A', action: 'ban' },
      { actor: 'B', action: 'ban' },
      { actor: 'A', action: 'pick' },
      { actor: 'B', action: 'pick' },
      { actor: 'A', action: 'pick' },
      { actor: 'B', action: 'pick' },
    ],
  };
  
  function runVetoOrder(
    teamA: TeamProfile,
    teamB: TeamProfile,
    higherSeedId: string,
    mapPool: readonly MapName[],
    format: MatchFormat,
    winProbHigher: Record<MapName, number>,
  ): VetoResult {
    const remaining: MapName[] = [...mapPool];
    const playedMaps: MapName[] = [];
    const steps: VetoStep[] = [];
  
    const getProbForActor = (actor: 'A' | 'B', map: MapName): number => {
      const actorTeam = actor === 'A' ? teamA : teamB;
      const pHigher = winProbHigher[map];
      return actorTeam.id === higherSeedId ? pHigher : 1 - pHigher;
    };
  
    for (const spec of VETO_SEQUENCES[format]) {
      let chosenIdx = 0;
      let bestMetric = spec.action === 'ban' ? Infinity : -Infinity;
  
      for (let i = 0; i < remaining.length; i++) {
        const m = remaining[i];
        const pActor = getProbForActor(spec.actor, m);
        if (spec.action === 'ban' && pActor < bestMetric) {
          bestMetric = pActor;
          chosenIdx = i;
        } else if (spec.action === 'pick' && pActor > bestMetric) {
          bestMetric = pActor;
          chosenIdx = i;
        }
      }
  
      const [chosenMap] = remaining.splice(chosenIdx, 1);
      const actorTeam = spec.actor === 'A' ? teamA : teamB;
      if (spec.action === 'pick') {
        playedMaps.push(chosenMap);
      }
  
      steps.push({
        actor: spec.actor,
        teamId: actorTeam.id,
        action: spec.action,
        map: chosenMap,
        teamAWinProb: winProbHigher[chosenMap],
      });
    }
  
    const decider = remaining[0];
    playedMaps.push(decider);
    steps.push({
      actor: 'DECIDER',
      teamId: null,
      action: 'decider',
      map: decider,
      teamAWinProb: winProbHigher[decider],
    });
  
    const mapWinProbsForHigherSeed = playedMaps.map((m) => winProbHigher[m]);
    const seriesWinProbForHigherSeed = exactSeriesWinProbability(mapWinProbsForHigherSeed);
  
    return {
      format,
      higherSeedId,
      lowerSeedId: teamA.id === higherSeedId ? teamB.id : teamA.id,
      higherSeedRole: teamA.id === higherSeedId ? 'A' : 'B',
      playedMaps,
      mapWinProbsForHigherSeed,
      seriesWinProbForHigherSeed,
      steps,
    };
  }
  
  export function simulateVeto(
    higherSeed: TeamProfile,
    lowerSeed: TeamProfile,
    mapPool: readonly MapName[],
    format: MatchFormat,
    options?: {
      model?: 'market' | 'fundamental';
      higherSeedShock?: number;
      lowerSeedShock?: number;
      config?: PartialEngineConfig;
    },
  ): VetoResult {
    if (mapPool.length !== 7) {
      throw new Error(`Valve Major veto requires exactly 7 maps, got ${mapPool.length}`);
    }
  
    const cfg = resolveEngineConfig(options?.config);
    const model = options?.model ?? 'fundamental';
    const shockH = options?.higherSeedShock ?? 0;
    const shockL = options?.lowerSeedShock ?? 0;
  
    const winProbHigher: Record<MapName, number> = {};
    for (const map of mapPool) {
      const rH = getEffectiveMapRating(higherSeed, map, model, shockH, cfg);
      const rL = getEffectiveMapRating(lowerSeed, map, model, shockL, cfg);
      winProbHigher[map] = eloWinProbability(rH, rL, cfg.eloScale);
    }
  
    const asTeamA = runVetoOrder(higherSeed, lowerSeed, higherSeed.id, mapPool, format, winProbHigher);
    const asTeamB = runVetoOrder(lowerSeed, higherSeed, higherSeed.id, mapPool, format, winProbHigher);
  
    return asTeamA.seriesWinProbForHigherSeed >= asTeamB.seriesWinProbForHigherSeed
      ? asTeamA
      : asTeamB;
  }