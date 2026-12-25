/**
 * BotArena Scarcity-Aware Bidding Strategy (deterministic, O(1) per order)
 *
 * Economics:
 *   Each duel has 30 orders (~90 expected capacity units) while both bots share
 *   only 48 total capacity (24 each), so capacity is severely scarce. Winning
 *   large, low-ceiling orders early wastes capacity that could earn far higher
 *   margin per unit on small or high-ceiling orders later.
 *
 * Strategy:
 *   1. Compute cost = 3 * size, room = ceiling - cost, and margin density = room / size.
 *      Pass immediately if size > capacity or room <= 0.
 *   2. On the final order (order 30), leftover capacity has zero value: bid cost + 1.
 *   3. Measure capacity surplus/scarcity via s = ln((capacity / (31 - order)) / 0.8),
 *      anchored at the opening ratio 24 / 30 = 0.8.
 *   4. Pass when density < threshold t(s, endgame): raise t when capacity is scarce
 *      (letting opponents burn capacity on traps), lower t toward 0 in surplus/endgame.
 *   5. Otherwise bid cost + round(f * room + seatBias), where fraction f decreases on
 *      high-density gold orders (bid aggressively to win them), increases when scarce
 *      (shade higher), and drops toward 0 in late-game surplus. Seat 1 wins ties and
 *      shifts +0.5; Seat 2 shifts -0.5 to break ties. Always clamp to [cost + 1, ceiling].
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface StrategyParams {
  fBase: number;
  fScarcity: number;
  fDensity: number;
  tBase: number;
  tSlope: number;
  endgame: number;
}

export const DEFAULT_PARAMS: StrategyParams = {
  fBase: 0.58,
  fScarcity: 0.08,
  fDensity: 0.20,
  tBase: 3.0,
  tSlope: 3.0,
  endgame: 0.0,
};

/**
 * Pure deterministic decision for a single BotArena order.
 * Returns a valid integer bid in [3*size + 1, ceiling], or 0 to pass.
 */
export function decide(
  order: number,
  size: number,
  ceiling: number,
  capacity: number,
  seat: number,
  params: StrategyParams = DEFAULT_PARAMS
): number {
  const cost = 3 * size;
  const room = ceiling - cost;

  if (size > capacity || room <= 0) {
    return 0;
  }

  // Final order: leftover capacity is worthless, secure any positive margin.
  if (order >= 30) {
    return cost + 1;
  }

  const ordersLeft = 31 - order; // 2..30
  const ratio = capacity / ordersLeft; // starts at 24/30 = 0.8
  const s = Math.log(ratio / 0.8); // <0 scarce, >0 surplus
  const density = room / size;

  // Late-game urgency scales up over the last 6 orders, weighted by surplus ratio.
  const late = ordersLeft <= 7 ? (7 - ordersLeft) / 6 : 0;
  const endgamePressure = late * Math.min(2.5, ratio) * params.endgame;

  // Pass threshold on margin density (points of room per unit of capacity).
  const threshold = Math.max(
    0,
    params.tBase - params.tSlope * s - endgamePressure * 3.0
  );
  if (density < threshold) {
    return 0;
  }

  // Target margin fraction of room:
  // - Shade higher when capacity is scarce (s < 0), lower in surplus (s > 0).
  // - Bid more aggressively (lower f) on high-density gold orders.
  // - Clear out surplus capacity in late orders.
  const densityTerm = Math.log(Math.max(density, 0.5) / 3.0);
  let f =
    params.fBase -
    params.fScarcity * s -
    params.fDensity * densityTerm -
    endgamePressure;

  if (f < 0) f = 0;
  else if (f > 1) f = 1;

  // Seat 1 wins equal bids, so Seat 1 bids 1 higher than Seat 2 for the same win chance.
  const seatBias = seat === 1 ? 0.5 : -0.5;
  const margin = Math.round(f * room + seatBias);

  const minBid = cost + 1;
  let bid = cost + margin;
  if (bid < minBid) bid = minBid;
  else if (bid > ceiling) bid = ceiling;

  return bid;
}

function runIO(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

  const entries = fs
    .readdirSync(inputDir)
    .filter((name) => name.endsWith(".in"))
    .sort();

  if (entries.length === 0) {
    throw new Error(`No .in file found in ${inputDir}`);
  }

  const inputFile = entries[0];
  const baseId = inputFile.slice(0, -3);
  const raw = fs.readFileSync(path.join(inputDir, inputFile), "utf8");
  const lines = raw.trim().split(/\r?\n/);
  const n = parseInt(lines[0].trim(), 10);

  const out: string[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const parts = lines[i + 1].trim().split(/\s+/);
    const order = parseInt(parts[0], 10);
    const size = parseInt(parts[1], 10);
    const ceiling = parseInt(parts[2], 10);
    const capacity = parseInt(parts[3], 10);
    const seat = parseInt(parts[4], 10);

    const bid = decide(order, size, ceiling, capacity, seat);
    out[i] = bid === 0 ? "pass" : String(bid);
  }

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, `${baseId}.out`), out.join("\n") + "\n", "utf8");
}

function isMainModule(): boolean {
  if (!process.argv[1]) return false;
  const selfPath = fileURLToPath(import.meta.url);
  const argPath = path.resolve(process.argv[1]);
  if (selfPath === argPath) return true;
  try {
    return fs.realpathSync(selfPath) === fs.realpathSync(argPath);
  } catch {
    return false;
  }
}

if (isMainModule()) {
  runIO();
}
