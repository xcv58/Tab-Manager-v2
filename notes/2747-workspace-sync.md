# Shallow MobX and incremental browser sync

[Issue #2747](https://github.com/xcv58/Tab-Manager-v2/issues/2747) · [Original comparison](2747-workspace-ui.md) · Baseline `96ec41e`

The extension and demo use the same lightweight [Tab](../packages/extension/src/js/stores/Tab.tsx) models. Each [Window](../packages/extension/src/js/stores/Window.tsx) owns a shallow list, a shallow ID map and the current active ID. Observable references track individual fields. Focus, selection and commands continue to refer to stable tab objects. The temporary UI adapters from the experiment have been removed. Search timing, highlighting, ranking, history and preferences are unchanged.

## How the manager chooses a read

| Situation                                                                                                                     | Browser work                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Ordinary title, URL, activation, move, close or creation                                                                      | Apply events to the existing window. Activation looks up the previous and next IDs. Icon resolution runs only when the URL or icon changes. |
| Known normal window gains focus                                                                                               | Use its metadata. Keep the browser lookup for unknown windows and possible manager popups.                                                  |
| Out-of-order move, insertion gap, ambiguous attachment or tab replacement in a known window                                   | Refresh that window. Concurrent repairs share a request.                                                                                    |
| Drop between known windows with default ordering                                                                              | Read the distinct source and destination windows in parallel. Validate both sides and publish one MobX action.                              |
| Ambiguous ownership, changed privacy, missing window, failed read or unrelated event during a suspended drop                  | Recover with a populated workspace read.                                                                                                    |
| Startup, explicit Sync, foreground reconciliation, failed-close recovery, last-used ordering after a drop and Safari recovery | Keep the existing full reconciliation path.                                                                                                 |

[WindowRefresh](../packages/extension/src/js/stores/WindowRefresh.ts) tracks only an in-flight request. It checks owners, private-window boundaries, positions, active state, expected arrivals and explicit replacements before any model is updated. Newer events invalidate a pending read. One retry is allowed before falling back. A newer global Sync supersedes any scoped read. Native order stays authoritative.

## Local results

Moving the three-tab AI tools group from window 1 into window 2 in the default 30-tab website demo yielded the same tab order and window counts of 7, 13 and 10. Temporary counters in each built demo recorded `windows.getAll` and `windows.getCurrent` on the baseline. The new implementation called `windows.get(2)` and `windows.get(1)`. This reduces the amount of data read. The number of calls in this example stays at two.

Medians in Chrome 159.0.8154.108 on macOS, using identical synthetic browser fixtures in the real React app. Each build had a warm-up and five measured runs per size, rotating the order. The second window contributes 12 tabs. Readiness includes two animation frames after the stores load. Heap is retained page JavaScript after forced garbage collection. Filter includes the existing debounce. These measurements exclude native API latency.

|  Tabs | Ready, baseline → new (ms) | JS heap, baseline → new (MiB) | Filter, baseline → new (ms) |
| ----: | -------------------------: | ----------------------------: | --------------------------: |
|   112 |              124.9 → 117.6 |                   9.27 → 8.33 |               222.6 → 221.5 |
| 1,012 |              171.2 → 153.2 |                 25.17 → 16.92 |               227.3 → 223.0 |
| 5,012 |              406.7 → 280.7 |                 99.76 → 58.74 |               295.3 → 260.3 |

- 111 unit suites passed with 1,002 passing tests, two skips and 23 matching Jest snapshots. The [new cases](../packages/extension/src/js/stores/__tests__/WindowStore.test.tsx) include a newer Sync superseding an old read, multi-window drops, replacement IDs, invalid snapshots, bounded retries and a source window closing during a drop.
- 17 manager and popup checkpoints matched the baseline for text, focus, selection, scroll, search, checked controls, active tabs and rendered rows. Fourteen images matched exactly. Three had 1, 1 and 14 raw pixel differences, all below the perceptual threshold.
- 73 selected installed-Chrome behavior cases passed on macOS, including ten group and drag cases. The search suite saved native captures separately because its original macOS history-list reference has different dimensions. All 15 targeted Linux checks passed against the read-only snapshots in Playwright 1.58.2 Noble. Hosted CI and live Firefox and Safari verification remain outstanding.

One macOS duplicate-tab capture retained “Doc” from a preceding search. A targeted replay reproduced the same image byte-for-byte on the unchanged baseline. With a fresh search context the two builds matched exactly. A browser-history capture also had 24 raw pixel differences in the search icon. No search code or reference images were changed.

Chrome, Firefox and website builds passed. ESLint and Prettier passed on changed code. A separate TypeScript check with explicit ambient types reported the same 522 diagnostics by file and error code as the baseline.

## Reproduction

Set `WORKSPACE_BASELINE_ROOT` to the absolute `packages/extension` directory of a separate baseline checkout with dependencies installed. The comparator uses local Playwright Chromium or the executable named by `CHROMIUM_PATH`.

```sh
pnpm performance:workspace:ui
pnpm performance:workspace:ui --reuse-build --measure
```

The [runner](../packages/extension/experiments/workspace/compare-ui.mjs) saves images, state, pixel differences and measurements to `.tmp/workspace-parity/`. Rebuild after any source change. Neither command refreshes checked-in snapshots.
