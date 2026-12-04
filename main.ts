// Undervisited Radar: rank the Roblox games under 25k visits most likely to
// pass 100k visits within the next 30 days.
//
// Model (tuned on the 12 public practice snapshots):
//   * level: mean of the last up-to-3 nonzero daily visits. For a game only a
//     few days old the launch level is the signal; averaging calendar days
//     would dilute it with pre-release zeros.
//   * growth: Theil-Sen slope of log(daily visits) over the nonzero days.
//     Robust to the one-day spikes that fade within days. Capped, and
//     ignored entirely for games with <= 3 nonzero days (a 2-point slope is
//     pure noise); those games are ranked by launch level, favorites and
//     session length instead.
//   * lastmx: last day / max day. A spike a few days ago has decayed below
//     its peak (lastmx < 1); a steady grower ends at its peak (lastmx = 1).
//   * staying power: favorites/visits and avg session length.
//   * spike penalty: a last-day jump of more than 2x is a spike, not growth.
//   * week type: platform drift from established games (>= 25k visits),
//     median growth of eligible games, and the count of strong growers
//     decide how many games to list and whether to list any at all. In a
//     week where nothing can break out (drift down, median growth negative,
//     few strong growers) the answer is the empty list: any pick scores 0
//     there, while an empty list scores 1. In quiet weeks only the top 2
//     go in (extra wrong picks dilute the score); viral weeks take all 10.
//
// Only the Node.js standard library is used. No network, no randomness,
// no clock: two runs produce identical bytes.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, basename } from "node:path";

const ELIGIBLE_MAX = 25000;
const TARGET = 100000;

interface Game {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily: number[];
}

interface Scored {
  id: string;
  score: number;
  ts: number;
  tsRaw: number;
  level: number;
  last3: number;
}

function theilSenSlope(daily: number[]): number {
  const pts: [number, number][] = [];
  for (let i = 0; i < daily.length; i++) {
    if (daily[i] > 0) pts.push([i, Math.log(daily[i])]);
  }
  if (pts.length < 2) return 0;
  const slopes: number[] = [];
  for (let a = 0; a < pts.length; a++) {
    for (let b = a + 1; b < pts.length; b++) {
      slopes.push((pts[b][1] - pts[a][1]) / (pts[b][0] - pts[a][0]));
    }
  }
  slopes.sort((x, y) => x - y);
  const m = slopes.length;
  return m % 2 === 1 ? slopes[(m - 1) / 2] : (slopes[m / 2 - 1] + slopes[m / 2]) / 2;
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length;
  return m % 2 === 1 ? s[(m - 1) / 2] : (s[m / 2 - 1] + s[m / 2]) / 2;
}

function scoreGame(g: Game): Scored {
  const d = g.daily;
  const nzVals = d.filter((v) => v > 0);
  const nz = nzVals.length;
  // Level: mean of the last up-to-3 nonzero days.
  const tail = nzVals.slice(-3);
  const level = tail.length > 0 ? tail.reduce((a, b) => a + b, 0) / tail.length : 0;
  // Growth: robust log slope, capped; meaningless on <= 3 nonzero days.
  // tsRaw keeps the uncapped slope for the week-type signals below.
  const tsRaw = theilSenSlope(d);
  let ts = nz <= 3 ? 0 : tsRaw;
  if (ts > 0.25) ts = 0.25;
  if (ts < -0.25) ts = -0.25;
  const maxDay = d.length > 0 ? Math.max(...d) : 0;
  const lastmx = maxDay > 0 ? d[d.length - 1] / maxDay : 0;
  const fav = g.visits > 0 ? g.favorites / g.visits : 0;
  let score =
    Math.log(Math.max(1, level)) +
    18 * ts +
    2 * lastmx +
    3 * fav +
    0.02 * g.avg_session_min;
  // A last-day jump over 2x is a spike, not sustained growth.
  if (d.length >= 2 && d[d.length - 2] > 0) {
    const jump = d[d.length - 1] / d[d.length - 2];
    if (jump > 2) score -= Math.log(jump / 2);
  }
  const last3 = d.length > 0 ? d.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, d.length) : 0;
  return { id: g.id, score, ts, tsRaw, level, last3 };
}

function main(): void {
  // argv wins (local testing), then the harness's env vars (grade-local's
  // process driver and any launcher that maps the mounts), then the
  // sandbox paths the real grader mounts.
  const inputDir = process.argv[2] ?? process.env.MAKEFUN_INPUT_DIR ?? "/input";
  const outputDir = process.argv[3] ?? process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  const files = readdirSync(inputDir).filter((f) => f.endsWith(".in"));
  if (files.length === 0) return;
  files.sort();
  const file = files[0];
  const id = basename(file, ".in");
  const snap = JSON.parse(readFileSync(join(inputDir, file), "utf8"));
  const games: Game[] = (snap.games ?? []).map((g: any) => ({
    id: String(g.id),
    visits: Number(g.visits) || 0,
    favorites: Number(g.favorites) || 0,
    avg_session_min: Number(g.avg_session_min) || 0,
    days_since_release: Number(g.days_since_release) || 1,
    daily: Array.isArray(g.daily_visits) ? g.daily_visits.map((v: any) => Number(v) || 0) : [],
  }));

  const eligible = games.filter((g) => g.visits < ELIGIBLE_MAX);
  const scored = eligible.map(scoreGame);
  scored.sort((a, b) => (b.score - a.score) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  // Week-type signals.
  const established = games.filter((g) => g.visits >= ELIGIBLE_MAX);
  let drift = 1;
  if (established.length > 0) {
    let w1 = 0;
    let w2 = 0;
    for (const g of established) {
      const n = g.daily.length;
      const half = Math.floor(n / 2);
      for (let i = 0; i < half; i++) w1 += g.daily[i];
      for (let i = n - half; i < n; i++) w2 += g.daily[i];
    }
    drift = w2 / Math.max(1, w1);
  }
  const medTs = median(scored.map((s) => s.tsRaw));
  const strong = scored.filter((s) => Math.min(s.tsRaw, 0.25) > 0.1 && s.last3 > 200).length;

  let k: number;
  if (drift < 0.98 && medTs < -0.01 && strong < 12) {
    // Nothing-breakout week: empty list is the only scoring answer.
    k = 0;
  } else if (medTs > 0.02 || drift > 1.25) {
    k = 10; // viral week: many breakouts, take the full list
  } else if (strong >= 15) {
    k = 5; // normal week
  } else {
    k = 2; // quiet week: short list, extra picks only dilute
  }

  const ranked = scored.slice(0, k).map((s) => s.id);
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(join(outputDir, id + ".out"), JSON.stringify({ ranked }) + "\n", "utf8");
}

main();
