# Autocomplete performance

[Issue #2748](https://github.com/xcv58/Tab-Manager-v2/issues/2748) follows the shallow MobX and browser synchronization changes in [#2749](https://github.com/xcv58/Tab-Manager-v2/pull/2749). The baseline is `8224cdb`.

## Decision

Keep autocomplete immediate. Continue to filter the workspace after 200 ms and highlight after 500 ms. History requests retain their timing and version checks.

The store checks the visible fields for accent-insensitive substrings. It passes matching documents to the existing ranker in their original order. A literal match in history still suppresses fuzzy tab matches. When neither source has a literal match, the ranker sees every tab. The menu observes the current grouped sections so that a focus change can reuse the list and a group rename can update it. No previous queries are stored.

## Measurements

The React profiling build ran in Chrome for Testing 153 on macOS with the isolated demo browser. The first window had 100 or 5,000 grouped tabs and the second had 12. Each size used a light manager and a dark popup, with history on and off. Each combination ran twice in alternating build order.

Each burst used a requested 35 ms between keys, settled for 650 ms and cleared before the next query. `Needle target` matched about 5% of tabs, `Ndltrgt` exercised fuzzy matching and `Work item` matched about 95%. `React` included a history entry when enabled. `CSS Grid` matched only history.

|  Tabs | Build     | Input p95 | Final local commit | Matching | Grouping | React rendering |
| ----: | :-------- | --------: | -----------------: | -------: | -------: | --------------: |
|   112 | Master    |   31.9 ms |             2.5 ms |   8.3 ms |   1.4 ms |         32.8 ms |
|   112 | Immediate |   32.5 ms |             1.9 ms |   5.2 ms |   0.9 ms |         32.0 ms |
| 5,012 | Master    |   63.6 ms |            20.7 ms | 144.6 ms |  30.2 ms |        196.9 ms |
| 5,012 | Immediate |   45.8 ms |             8.7 ms |  69.9 ms |  13.9 ms |        104.2 ms |

The input column pools keystrokes and reports the 95th percentile to two animation frames, a proxy for paint. Other columns show medians per burst. The final local commit starts at the last input and ends when React commits that query to the result list. Matching includes mode detection, substring filtering, ranking and text match calls. Those timings and grouping can overlap React rendering.

The final query, match mode, ordered tab IDs, mounted option keys and history count agreed in all 80 pairs. The 5,012-tab runs each recorded 844 React commits across 40 bursts. For `Needle target`, median matching fell from 234 to 58 ms per burst and grouped section builds fell from 28 to 12. Fuzzy and broad searches still rank many tabs. The small workspace showed little difference in the two-frame timing. These local timings include profiler overhead and simulated history. They do not establish visual parity or real browser history latency.

## Scheduling experiment

A temporary build ran the first query immediately, then waited for 60 ms of quiet with a maximum wait of 120 ms. In the 5,012-tab manager with history enabled, each build ran the first three queries three times.

| Metric                                            | Immediate | With delay |
| ------------------------------------------------- | --------: | ---------: |
| Tab scans                                         |        81 |         54 |
| Previous query still active at the next frame     |   0 of 87 |   58 of 87 |
| Median last input to local result plus two frames |   22.0 ms |    59.6 ms |
| React commits                                     |       216 |        241 |

The delayed prototype saved scans but left a window in which Enter or a click could refer to the prior query. We measured stale queries. Whether users would activate an unintended result remains untested. The delay is excluded from the implementation.
