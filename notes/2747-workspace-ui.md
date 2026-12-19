# Workspace store comparison in the real UI

[Issue #2747](https://github.com/xcv58/Tab-Manager-v2/issues/2747) · [First experiment](2747-workspace-profile.md) · Baseline `96ec41e` including [#2746](https://github.com/xcv58/Tab-Manager-v2/pull/2746)

**Prefer shallow MobX for the next prototype.** Both variants reduced startup time and retained JavaScript heap in large workspaces. The plain map saved another 9.7 ms in the 5,012-tab run, within the run-to-run variation of the shallow build. It also needed custom subscriptions and a MobX bridge. There is no evidence here that removing MobX from the entire app would improve the user experience.

The [implementation follow-up](2747-workspace-sync.md) covers the production code path. The comparison below describes commit `096b4fa`, before removing the temporary adapters.

## What changed

The regular extension and website use the existing store. A local build can alias the optional data interface to the experimental adapter. Each window gets an indexed store. A tab retains its object identity for focus, selection, commands and drag operations. Lightweight records hold metadata such as title, URL, active state and group. Native tab order and the existing browser event and refresh logic stay in place.

- **Shallow MobX** uses observable maps whose entries are immutable records.
- **Plain maps** use keyed listeners. MobX atoms relay changes to existing consumers in the UI, layout and search.
- Both variants skip much of the per-tab observable, action and computed setup. The comparison with the default includes all of these differences. Both keep some MobX state. Neither ships by default.

No changes were made to search timing, ranking, autocomplete or history requests. [Search scheduling](https://github.com/xcv58/Tab-Manager-v2/issues/2748) remains separate.

## Measurements

The same React App, virtualized rows and demo browser adapter ran in Chrome 159.0.8154.108 on macOS. The first window contained 100, 1,000 or 5,000 grouped tabs. The second contained 12. Each sample used a fresh page with the same fixture fingerprint. The order rotated between builds. Each cell is a median of five measurements after a warm-up for that size and variant.

| Total tabs | Store   | Ready (ms) | JS heap (MiB) | Input (ms) | Filter (ms) |
| ---------: | :------ | ---------: | ------------: | ---------: | ----------: |
|        112 | Current |      138.7 |          9.27 |       19.1 |       225.4 |
|        112 | Shallow |      123.1 |          8.35 |       22.0 |       221.8 |
|        112 | Plain   |      119.4 |          8.36 |       21.1 |       224.9 |
|      1,012 | Current |      167.5 |         25.17 |       20.2 |       232.7 |
|      1,012 | Shallow |      145.8 |         16.46 |       18.9 |       230.2 |
|      1,012 | Plain   |      147.0 |         16.57 |       19.2 |       228.9 |
|      5,012 | Current |      414.6 |         99.76 |       51.6 |       285.1 |
|      5,012 | Shallow |      299.8 |         56.39 |       43.5 |       255.9 |
|      5,012 | Plain   |      290.1 |         56.91 |       42.0 |       258.5 |

Ready runs from page navigation until two animation frames after initial loading and preferences are ready. Both search timers start at the input event. Input ends after two animation frames. Filter ends two frames after the effective query changes. Filter includes the 200 ms debounce. Heap measures the page's JavaScript after forced garbage collection. These are local app measurements with synthetic data. They exclude real browser API latency. Smaller differences at 112 tabs should be treated as noise until repeated.

The first search had a median of 9 React commits on current and 10 on both candidates at the measurement cutoff. A follow-up trace allowed 900 ms for each interaction, including highlights. With 112 tabs the extra commit appeared on the first search, with duration below 0.1 ms in that trace. With 5,012 tabs all three recorded 10 commits in that trace. Clearing and repeating the query produced 5 and 6 commits respectively on every build at both sizes. This is a useful follow-up for profiling. A commit count alone does not establish a visible delay.

## Regression coverage

The baseline for browser comparisons used a clean checkout of `1fbb5b9`, whose tree matches `96ec41e`. The default Jest run uses the local branch with the adapter disabled, so all three configurations include the new tests.

- All three configurations passed 111 unit suites each, with 988 tests passed, two skipped and 23 Jest snapshots passed.
- The real App with controlled data matched the baseline at 13 light manager and four dark popup checkpoints per candidate. Checks cover search, arrow navigation, clearing, group collapse, hover, selection, an external move and close, scrolling, group drag across windows, pinning, and typing quickly followed by Enter. Enter activated tab 41 in all three builds.
- The comparison checks actual text, rendered rows, active tab indicators, focused element, highlighted suggestion, checked controls, scroll position, selection and result counts. It also checks for detached DOM references, stale selections and stale focus. Of 34 screenshot pairs, 29 were pixel-identical. The other five differed by one or 24 raw pixels. Zero pixels exceeded the perceptual comparison threshold in any pair.
- [New regression cases](../packages/extension/src/js/stores/__tests__/WorkspaceUI.test.ts) cover the interval between detach and attach, a selected tab changing windows during a refresh, and delayed browser acknowledgements after bulk removal. The first case caught both prototypes losing the selected label before attach. A weak map keyed by the old model keeps its last record available during that gap.

### Installed Chromium extension

- All three builds passed the same 73 selected behavioral cases on macOS. These include 63 cases for focus, keyboard commands, browser search, fixture behavior and tab moves, and ten more for native groups, commands and drag-and-drop. The unchanged baseline timed out on wheel navigation in one parallel run. Its full 63-case rerun passed with one worker.
- The checked-in macOS search history reference is 1184 × 85. All three local builds produced 1152 × 84. The original assertion failed on all three. The behavior run bypassed image assertions and saved the six search captures for direct comparison. Loading each extension at the same filesystem path kept its extension ID stable. All six matched exactly across builds in the final run. An earlier run with separate installation paths also caught a stale query in the baseline's duplicate screenshot, which did not recur. No snapshots were updated.
- All three builds passed 15 targeted checks each in local Linux Chromium using the Playwright 1.58.2 Noble container and read-only snapshots from the baseline. These covered popup and manager layouts, native group editing and drag handles, dark theme, tab actions, command options, focus after close, history, duplicate tabs and no-results states. This includes the history list that differed on macOS. Hosted Linux CI has not run for this branch.
- Extension and website builds passed. The local site demo passed collapse, expand, selection, search, clear and reload checks. ESLint and Prettier passed on changed code. A separate TypeScript check with explicit ambient types produced the same 522 existing diagnostics on both trees after normalizing locations.

## Remaining risks

The experiment still duplicates some order bookkeeping. Refreshes may invoke extra icon processing. Rejected updates need bounded recovery before production adoption. The real browser comparisons cover Chromium. Firefox tree behavior, Safari gaps, private windows, a busy browser during startup and failed browser commands need further live exercise. Keep the current release implementation until these cases and the normal CI checks pass. Sampled screenshots cannot exclude a transient difference between checkpoints.

## Reproduce the original experiment

Use a separate checkout of `096b4fa` for these commands. For the current two-build comparison see the [implementation notes](2747-workspace-sync.md).

Use the repository's workspace dependencies and Playwright Chromium, or set `CHROMIUM_PATH` to a Chrome executable. For an independent baseline set `WORKSPACE_BASELINE_ROOT` to the absolute `packages/extension` path in a clean checkout of the baseline with dependencies installed. By default the comparison uses the current checkout with the adapter disabled.

```sh
pnpm performance:workspace:ui
pnpm performance:workspace:ui --reuse-build --measure
pnpm test:unit
for variant in shallow plain; do
  WORKSPACE_COMPARISON="$variant" pnpm --filter ./packages/extension test --silent --config experiments/workspace/jest.config.js
done
```

The [comparison runner](../packages/extension/experiments/workspace/compare-ui.mjs) writes state, PNGs, raw differences and timing samples under `.tmp/workspace-ui/`. It fails for state differences, page errors, failed interaction checks, or more than ten perceptibly different pixels at a checkpoint. Use `--reuse-build` only after building the same revision.

For native browser checks, `node packages/extension/experiments/workspace/build-ui.js shallow extension` builds a loadable extension under `.tmp/workspace-ui/shallow/extension/`. Substitute `plain` or `current` for the other two variants. Run Playwright against an isolated copy of the integration fixtures with the chosen extension at the expected `packages/extension/build/build_chrome` path. Use `--update-snapshots=none` and keep generated captures outside the repository's baseline directories.
