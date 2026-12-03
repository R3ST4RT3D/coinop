# COINOP — CS2 Major Pick'Em & Tournament Simulator

**COINOP** is a client-side, deterministic esports tournament simulator and Pick'Em optimizer built with **React, TypeScript, Vite, and Web Workers**. It models 16-team Valve Swiss stages via Monte Carlo simulation and solves 8-team Single-Elimination Playoffs across all 128 exact bracket states.

## Core Capabilities

- **Off-Thread Monte Carlo Swiss Engine:** Runs 2,500 to 25,000+ deterministic simulations in a dedicated Web Worker (`src/workers/sim.worker.ts`) using Valve's Buchholz seeding, rematch avoidance, and BO1/BO3/BO5 map-veto mechanics.
- **Dual-Model & Minimax Pick'Em Optimizer:** Compares **Fundamental (VRS/Elo)** vs. **Market** odds, detects `3-0` / `0-3` Round 1–3 collision risks, and computes both **Max Pass Rate** and **Minimax-Hedged** Pick'Em cards.
- **Empirical Bayes Map-Offset Shrinkage:** Converts raw team map W–L records into stabilized Elo map deltas (`computeMapOffsetsFromRecords`), preventing small-sample noise from skewing veto probabilities.
- **Live Multi-Round Progression & Rooting Guide:** Lock completed match winners to auto-advance Swiss rounds (`R1 -> R5`) and compute pass-rate swings (`Who to Root For`) across every remaining matchup.
- **Exact 128-State Playoff Solver:** Evaluates all 128 Quarterfinal-to-Grand-Final paths instantaneously, supporting BO3/BO5 Grand Finals, interactive upset locking, and **Diamond Coin** sweep optimization.
- **Automated Data Sync CLI:** Includes Node.js scripts to pull live Valve Regional Standings (`npm run sync:vrs`) and Liquipedia stage results (`npm run sync:live`) directly into static tournament presets.

## Tech Stack

- **Frontend:** React, TypeScript, Tailwind CSS, Vite
- **Compute:** Native Web Workers, deterministic PRNG, Vitest unit test suite
- **Data Pipelines:** Node.js CLI scripts (`scripts/sync-vrs.mjs`, `scripts/sync-live.mjs`)

## Local Development

```bash
npm install
npm run dev