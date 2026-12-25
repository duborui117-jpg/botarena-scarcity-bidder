import { decide, DEFAULT_PARAMS } from "./main.ts";

// Deterministic seeded PRNG (mulberry32)
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

function clampBid(bid, size, ceiling, capacity) {
  const cost = 3 * size;
  if (size > capacity || ceiling <= cost || bid === 0) return 0;
  if (bid < cost + 1) return cost + 1;
  if (bid > ceiling) return ceiling;
  return bid;
}

// 8 opponent archetypes: pure functions of (order, size, ceiling, capacity, seat, rng)
const ARCHETYPES = [
  {
    name: "greedy-low",
    fn(order, size, ceiling, capacity, seat, rng) {
      const cost = 3 * size;
      if (size > capacity || ceiling <= cost) return 0;
      return cost + 1;
    },
  },
  {
    name: "cost-plus-fixed",
    fn(order, size, ceiling, capacity, seat, rng) {
      const cost = 3 * size;
      const bid = cost + 4;
      if (size > capacity || bid > ceiling) return 0;
      return bid;
    },
  },
  {
    name: "random-fixed-seed",
    fn(order, size, ceiling, capacity, seat, rng) {
      const cost = 3 * size;
      if (size > capacity || ceiling <= cost) return 0;
      if (rng() < 0.2) return 0;
      return randInt(rng, cost + 1, ceiling);
    },
  },
  {
    name: "hoarder",
    fn(order, size, ceiling, capacity, seat, rng) {
      const cost = 3 * size;
      const room = ceiling - cost;
      if (size > capacity || room <= 0) return 0;
      if (room / size < 2.5 && order < 26) return 0;
      return clampBid(cost + Math.floor(0.5 * room), size, ceiling, capacity);
    },
  },
  {
    name: "value-density",
    fn(order, size, ceiling, capacity, seat, rng) {
      const cost = 3 * size;
      const room = ceiling - cost;
      if (size > capacity || room <= 0) return 0;
      if (room / size < 1.0) return 0;
      return clampBid(cost + Math.floor(0.35 * room), size, ceiling, capacity);
    },
  },
  {
    name: "ceiling",
    fn(order, size, ceiling, capacity, seat, rng) {
      const cost = 3 * size;
      if (size > capacity || ceiling <= cost) return 0;
      return ceiling;
    },
  },
  {
    name: "midpoint",
    fn(order, size, ceiling, capacity, seat, rng) {
      const cost = 3 * size;
      const room = ceiling - cost;
      if (size > capacity || room <= 0) return 0;
      return clampBid(cost + Math.floor(room / 2), size, ceiling, capacity);
    },
  },
  {
    name: "mirror",
    isMirror: true,
    fn(order, size, ceiling, capacity, seat, rng) {
      return decide(order, size, ceiling, capacity, seat, DEFAULT_PARAMS);
    },
  },
];

function createDeckPool(numDuels, baseSeed) {
  const deckRng = mulberry32(baseSeed);
  const sizes = new Uint8Array(numDuels * 30);
  const ceilings = new Uint8Array(numDuels * 30);
  for (let i = 0; i < numDuels * 30; i++) {
    sizes[i] = randInt(deckRng, 1, 5);
    ceilings[i] = randInt(deckRng, 8, 28);
  }
  return { sizes, ceilings, numDuels, baseSeed };
}

function playHalfFlat(sizes, ceilings, offset, bot1Fn, bot2Fn, rng1, rng2) {
  let cap1 = 24;
  let cap2 = 24;
  let prof1 = 0;
  let prof2 = 0;

  for (let i = 0; i < 30; i++) {
    const order = i + 1;
    const size = sizes[offset + i];
    const ceiling = ceilings[offset + i];
    const cost = 3 * size;

    const b1 = bot1Fn(order, size, ceiling, cap1, 1, rng1);
    const b2 = bot2Fn(order, size, ceiling, cap2, 2, rng2);

    const v1 = b1 > cost && b1 <= ceiling && size <= cap1;
    const v2 = b2 > cost && b2 <= ceiling && size <= cap2;

    if (v1 && (!v2 || b1 <= b2)) {
      cap1 -= size;
      prof1 += b1 - cost;
    } else if (v2) {
      cap2 -= size;
      prof2 += b2 - cost;
    }
  }

  return [prof1, prof2];
}

function evaluateArchetypePool(params, archetype, pool) {
  const heroFn = (order, size, ceiling, capacity, seat) =>
    decide(order, size, ceiling, capacity, seat, params);
  const oppFn = archetype.fn;
  const needsRng = archetype.name === "random-fixed-seed";
  const { sizes, ceilings, numDuels, baseSeed } = pool;

  let wins = 0;
  let profitDiffSum = 0;
  let heroProfitSum = 0;
  let oppProfitSum = 0;

  for (let d = 0; d < numDuels; d++) {
    const offset = d * 30;
    const oppRng1 = needsRng
      ? mulberry32((baseSeed ^ Math.imul(d + 1, 2654435761)) >>> 0)
      : null;
    const oppRng2 = needsRng
      ? mulberry32((baseSeed ^ Math.imul(d + 1, 2246822519)) >>> 0)
      : null;

    // Playing 1: Hero = seat 1, Opponent = seat 2
    const [h1, o1] = playHalfFlat(sizes, ceilings, offset, heroFn, oppFn, null, oppRng1);
    // Playing 2: Opponent = seat 1, Hero = seat 2
    const [o2, h2] = playHalfFlat(sizes, ceilings, offset, oppFn, heroFn, oppRng2, null);

    const hTotal = h1 + h2;
    const oTotal = o1 + o2;
    heroProfitSum += hTotal;
    oppProfitSum += oTotal;
    profitDiffSum += hTotal - oTotal;

    if (hTotal > oTotal) wins += 1;
    else if (hTotal === oTotal) wins += 0.5;
  }

  return {
    name: archetype.name,
    isMirror: Boolean(archetype.isMirror),
    winRate: wins / numDuels,
    meanDiff: profitDiffSum / numDuels,
    meanHero: heroProfitSum / numDuels,
    meanOpp: oppProfitSum / numDuels,
  };
}

function evaluateAllWithPools(params, archetypes, pools) {
  const results = [];
  for (let i = 0; i < archetypes.length; i++) {
    results.push(evaluateArchetypePool(params, archetypes[i], pools[i]));
  }
  const nonMirror = results.filter((r) => !r.isMirror);
  const meanWin = nonMirror.reduce((s, r) => s + r.winRate, 0) / nonMirror.length;
  const meanDiff = nonMirror.reduce((s, r) => s + r.meanDiff, 0) / nonMirror.length;
  const minWin = Math.min(...nonMirror.map((r) => r.winRate));
  return { results, meanWin, meanDiff, minWin };
}

function evaluateAll(params, numDuels, includeMirror = true) {
  const list = includeMirror ? ARCHETYPES : ARCHETYPES.filter((a) => !a.isMirror);
  const pools = list.map((_, i) => createDeckPool(numDuels, 0x13579bdf + i * 10007));
  return evaluateAllWithPools(params, list, pools);
}

function runSweep() {
  const t0 = performance.now();
  const nonMirror = ARCHETYPES.filter((a) => !a.isMirror);

  const stage1Duels = 500;
  const stage2Duels = 4000;
  const pools1 = nonMirror.map((_, i) => createDeckPool(stage1Duels, 0x2468ace1 + i * 10007));
  const pools2 = nonMirror.map((_, i) => createDeckPool(stage2Duels, 0x97531bdf + i * 10007));

  console.log(`=== Stage 1: Coarse Grid Sweep (${stage1Duels} duels/archetype x 7) ===`);
  const grid = {
    fBase: [0.46, 0.52, 0.58, 0.64],
    fScarcity: [0.04, 0.08, 0.14],
    fDensity: [0.14, 0.20, 0.26, 0.32],
    tBase: [2.4, 3.0, 3.6, 4.2],
    tSlope: [2.0, 2.6, 3.2],
    endgame: [0.00, 0.05],
  };

  const candidates = [];
  for (const fBase of grid.fBase) {
    for (const fScarcity of grid.fScarcity) {
      for (const fDensity of grid.fDensity) {
        for (const tBase of grid.tBase) {
          for (const tSlope of grid.tSlope) {
            for (const endgame of grid.endgame) {
              const params = { fBase, fScarcity, fDensity, tBase, tSlope, endgame };
              const ev = evaluateAllWithPools(params, nonMirror, pools1);
              candidates.push({ params, ...ev });
            }
          }
        }
      }
    }
  }

  candidates.sort((a, b) => {
    if (Math.abs(b.meanWin - a.meanWin) > 1e-6) return b.meanWin - a.meanWin;
    return b.meanDiff - a.meanDiff;
  });

  console.log(
    `Evaluated ${candidates.length} grid points in ${((performance.now() - t0) / 1000).toFixed(1)}s`
  );
  console.log("Top 10 from Stage 1:");
  for (let i = 0; i < Math.min(10, candidates.length); i++) {
    const c = candidates[i];
    const perArch = c.results.map((r) => `${r.name.slice(0, 6)}:${(r.winRate * 100).toFixed(1)}%`).join(" ");
    console.log(
      `  #${i + 1} win=${(c.meanWin * 100).toFixed(2)}% min=${(c.minWin * 100).toFixed(2)}% diff=${c.meanDiff.toFixed(2)} | ${perArch}\n      params=${JSON.stringify(c.params)}`
    );
  }

  console.log(`\n=== Stage 2: Fine Sweep (${stage2Duels} duels/archetype x 7) ===`);
  const best1 = candidates[0].params;
  const fineMap = new Map();
  const addFine = (p) => {
    const clean = {
      fBase: Math.round(Math.max(0.05, Math.min(0.85, p.fBase)) * 100) / 100,
      fScarcity: Math.round(Math.max(0, Math.min(0.4, p.fScarcity)) * 100) / 100,
      fDensity: Math.round(Math.max(0, Math.min(0.45, p.fDensity)) * 100) / 100,
      tBase: Math.round(Math.max(0, Math.min(5.5, p.tBase)) * 100) / 100,
      tSlope: Math.round(Math.max(0, Math.min(4.5, p.tSlope)) * 100) / 100,
      endgame: Math.round(Math.max(0, Math.min(0.8, p.endgame)) * 100) / 100,
    };
    fineMap.set(JSON.stringify(clean), clean);
  };

  for (let i = 0; i < Math.min(12, candidates.length); i++) {
    addFine(candidates[i].params);
  }
  for (const df of [-0.04, 0, 0.04]) {
    for (const ds of [-0.04, 0, 0.04]) {
      for (const dd of [-0.04, 0, 0.04]) {
        for (const dt of [-0.3, 0, 0.3]) {
          addFine({
            fBase: best1.fBase + df,
            fScarcity: best1.fScarcity + ds,
            fDensity: best1.fDensity + dd,
            tBase: best1.tBase + dt,
            tSlope: best1.tSlope,
            endgame: best1.endgame,
          });
        }
      }
    }
  }
  for (const dts of [-0.4, -0.2, 0, 0.2, 0.4]) {
    for (const de of [-0.1, -0.05, 0, 0.05, 0.1]) {
      addFine({
        ...best1,
        tSlope: best1.tSlope + dts,
        endgame: best1.endgame + de,
      });
    }
  }

  const fineResults = [];
  for (const params of fineMap.values()) {
    const ev = evaluateAllWithPools(params, nonMirror, pools2);
    fineResults.push({ params, ...ev });
  }

  fineResults.sort((a, b) => {
    if (Math.abs(b.meanWin - a.meanWin) > 1e-6) return b.meanWin - a.meanWin;
    return b.meanDiff - a.meanDiff;
  });

  console.log(
    `Evaluated ${fineResults.length} fine points in ${((performance.now() - t0) / 1000).toFixed(1)}s`
  );
  console.log("Top 10 from Stage 2:");
  for (let i = 0; i < Math.min(10, fineResults.length); i++) {
    const c = fineResults[i];
    const perArch = c.results.map((r) => `${r.name.slice(0, 6)}:${(r.winRate * 100).toFixed(1)}%`).join(" ");
    console.log(
      `  #${i + 1} win=${(c.meanWin * 100).toFixed(2)}% min=${(c.minWin * 100).toFixed(2)}% diff=${c.meanDiff.toFixed(2)} | ${perArch}\n      params=${JSON.stringify(c.params)}`
    );
  }
}

function runReport(numDuels = 25000) {
  const t0 = performance.now();
  const ev = evaluateAll(DEFAULT_PARAMS, numDuels, true);
  const elapsed = ((performance.now() - t0) / 1000).toFixed(2);

  console.log(`BotArena Scarcity-Bidder Simulation (${numDuels} duels/archetype, ${elapsed}s)`);
  console.log(`Params: ${JSON.stringify(DEFAULT_PARAMS)}\n`);
  console.log(
    "Archetype".padEnd(20) +
      "Win Rate".padStart(10) +
      "Mean Diff".padStart(12) +
      "Hero Avg".padStart(11) +
      "Opp Avg".padStart(11)
  );
  console.log("-".repeat(64));

  for (const r of ev.results) {
    const tag = r.isMirror ? " (sanity)" : "";
    console.log(
      (r.name + tag).padEnd(20) +
        `${(r.winRate * 100).toFixed(2)}%`.padStart(10) +
        `${r.meanDiff >= 0 ? "+" : ""}${r.meanDiff.toFixed(2)}`.padStart(12) +
        r.meanHero.toFixed(2).padStart(11) +
        r.meanOpp.toFixed(2).padStart(11)
    );
  }

  console.log("-".repeat(64));
  console.log(
    "Mean (1-7)".padEnd(20) +
      `${(ev.meanWin * 100).toFixed(2)}%`.padStart(10) +
      `${ev.meanDiff >= 0 ? "+" : ""}${ev.meanDiff.toFixed(2)}`.padStart(12)
  );
}

const args = process.argv.slice(2);
if (args.includes("--sweep")) {
  runSweep();
} else {
  runReport(25000);
}
