# Sol1h AlphaEvolve Core-Ratchet & CLV Dispersion V3

[![make.fun · u-vinzsenzo-hourly-solana-trading-5475075b](https://make.fun/badge/u-vinzsenzo-hourly-solana-trading-5475075b.svg)](https://make.fun/bounty/u-vinzsenzo-hourly-solana-trading-5475075b?utm_source=github&utm_medium=readme&utm_campaign=u-vinzsenzo-hourly-solana-trading-5475075b)
[![rank](https://make.fun/badge/u-vinzsenzo-hourly-solana-trading-5475075b/TranDuy-eth/sol1h-vinzsenzo-v3/rank.svg)](https://make.fun/bounty/u-vinzsenzo-hourly-solana-trading-5475075b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-vinzsenzo-hourly-solana-trading-5475075b)
[![reward](https://make.fun/badge/u-vinzsenzo-hourly-solana-trading-5475075b/TranDuy-eth/sol1h-vinzsenzo-v3/reward.svg)](https://make.fun/bounty/u-vinzsenzo-hourly-solana-trading-5475075b?utm_source=github&utm_medium=readme&utm_campaign=u-vinzsenzo-hourly-solana-trading-5475075b)

Deterministic `agent-fun/bars-replay/v1` hourly Solana ecosystem strategy evolved via a 25-iteration AlphaEvolve crossover loop (`8/8` regimes beating Buy-and-Hold, `Composite: +152.08`, `Worst Margin: +0.86`, `guardrails_all_pass: true` across `0.85x`, `1.00x`, and `1.15x` parameter perturbations).

## Strategy Architecture

- **Bar-0 99.5% Core Initialization:** Enters 99.5% equal-weight core at `seq === state.warmupBars` (unless `warmupBars >= 12` already proves an active bear/cascade regime).
- **Asymmetric Ratchet Cascade Breaker:** Rapidly flattens core to `0%` on broad 1h/3h crashes (`-2.8%` 1h or `-3.3%` 3h with `>= 5/7` falling and no prior 15h uptrend) or downtrend-gated 3h cascades (`-2.8%` 3h when `bR15Pre < 0` and `basketEma4 < basketEma18`).
- **Fast V-Thrust & Cooldown Re-entry:** Re-enters 99.5% core on capitulation bounce (`dropSinceCut <= -1.2%` and `bR1 >= +0.5%`), strong V-thrust (`medR2 >= +1.3%` and `>= 6/7` green 1h), or after a 4-bar cooldown with `+0.8%` 2h basket bounce.
- **CLV-Filtered Cross-Sectional Dispersion Transfer:** While core is active, trims `+3.0%` relative outperformers and tilts toward `-2.4%` oversold laggards with `CLV >= 0.48` (respecting 1-bar sell-proceeds timing and a `0.0062` weight deadband).
