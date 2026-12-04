# Undervisited Radar

[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Mittominato/undervisited-radar-20261204/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Mittominato/undervisited-radar-20261204/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

A forecaster for make.fun's **Undervisited Radar: Rank the Next Roblox
Breakout** bounty. It reads one snapshot of Roblox game records from
`/input/<id>.in` and writes a ranked shortlist of the games under 25,000
total visits most likely to pass 100,000 visits within the next 30 days to
`/output/<id>.out`.

## How it works

Each eligible game is scored from its 14 days of daily visits:

- **Level** — mean of the last up-to-3 nonzero daily visits. For a game only
  a few days old the launch level is the signal; averaging calendar days
  would dilute it with pre-release zeros.
- **Growth** — Theil–Sen slope of log(daily visits) over the nonzero days.
  Robust to the one-day spikes that fade within days. Capped, and ignored
  entirely for games with 3 or fewer nonzero days (a 2-point slope is pure
  noise); those games are ranked by launch level, favorites and session
  length instead.
- **Shape** — last day / max day: a spike a few days ago has decayed below
  its peak, a steady grower ends at its peak. A last-day jump over 2x is
  penalised as a spike, not growth.
- **Staying power** — favorites / visits and average session length.

The week itself is classified from platform drift (established games'
week-2 vs week-1 daily visits), the median growth of eligible games, and
the count of strong growers. That decides how many games to list — 2 in a
quiet week, 5 in a normal week, 10 in a viral week — and whether to list
any at all: in a week where nothing can break out the answer is the empty
list (any pick scores 0 there, an empty list scores 1).

## Running

```sh
node main.ts            # reads /input, writes /output
node main.ts <in> <out> # local testing override
```

Node 22, standard library only. No network, no randomness, no clock:
two runs produce identical bytes. A run takes ~0.2 s on the public
examples (cap: 2 s).

## Practice results

Scored with the kit's pack checker (bar 0.4; ex1 needs 1.0): **12 of 13
pass** — ex1 1.0000, p02 1.0000, p03 0.7654, p04 0.6164, p05 0.5531,
p06 0.5356, p07 0.7467, p08 0.8630, p09 0.8166, p10–p12 1.0000 (empty
lists on the nothing-broke-out weeks). p01 scores 0.3869: one of its two
breakouts is a 3-day-old launch whose daily visits were already declining
at the snapshot, which no snapshot signal can catch.

## License

MIT — see [LICENSE](LICENSE).
