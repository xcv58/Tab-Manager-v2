# Which part of the tab store is expensive?

[Issue #2747](https://github.com/xcv58/Tab-Manager-v2/issues/2747) · Baseline `96ec41e` including [#2746](https://github.com/xcv58/Tab-Manager-v2/pull/2746)

The [real UI follow-up](2747-workspace-ui.md) compares the same approaches in the actual manager and popup.

**Try lightweight records with shallow MobX maps in the real UI first.** At 5,000 grouped tabs both indexed stores built in under 2 ms. Moving from shallow MobX to plain maps saved a further 0.1 ms and 0.68 MiB of retained heap. These differences provide little support for replacing all the UI subscriptions today. The result could change once we include the real layout, commands and derived state.

The prototype is isolated from production. The extension and site keep their existing stores, refresh policy and search timing.

## What changed in the experiment

- **Current** uses the merged Window and Tab models, Window.updateSnapshot and WindowStore event handlers. The profiler also reads group membership.
- **Shallow** stores plain records by ID in shallow MobX maps. React rows read records with observer.
- **Plain** uses the same [IndexedWorkspace](../packages/extension/src/js/stores/IndexedWorkspace.ts) code with native maps. React reads stable snapshots through useSyncExternalStore. The store owns listener cleanup, notification batching within an event and snapshot identity.

The indexed variants use the same field projection, ordered IDs, group membership and active ID per window. A title update checks ownership and retains the indexed position. Activation changes at most two records. A structural change rebuilds the affected window and still costs time proportional to its size. A scoped read can finish during unrelated events, while an ambiguous transfer requests reconciliation with both owners. Callers must handle a rejected read or event.

## Local measurements

Medians of five samples per cell after one warmup, with rotating order. Headless Chrome 159.0.8154.108, Apple M4, Node 22.14.0. Each triple lists **current / shallow / plain**. Times near 0.1 ms are close to the clock resolution.

|   Tabs | Shape       | Build models (ms) | Retained heap (MiB)  | Refresh unchanged (ms) |
| -----: | ----------- | ----------------- | -------------------- | ---------------------- |
|    100 | One group   | 4.3 / 0.1 / 0.1   | 1.63 / 0.08 / 0.06   | 0.3 / <0.1 / 0.1       |
|    100 | 4 windows   | 5.1 / 0.1 / 0.1   | 1.67 / 0.07 / 0.06   | 0.4 / 0.1 / 0.1        |
|  1,000 | One group   | 24.9 / 0.7 / 0.4  | 16.13 / 0.74 / 0.61  | 2.7 / 0.4 / 0.4        |
|  1,000 | 40 windows  | 27.8 / 0.9 / 0.6  | 16.63 / 0.75 / 0.61  | 3.2 / 0.4 / 0.4        |
|  5,000 | One group   | 123.2 / 1.8 / 1.7 | 80.58 / 3.75 / 3.07  | 16.2 / 1.6 / 1.5       |
|  5,000 | 200 windows | 122.1 / 1.8 / 1.6 | 83.07 / 3.80 / 3.07  | 13.8 / 1.6 / 1.7       |
| 10,000 | One group   | 272.8 / 3.2 / 2.6 | 161.12 / 7.49 / 6.12 | 37.6 / 3.2 / 2.9       |
| 10,000 | 400 windows | 246.0 / 3.6 / 3.0 | 166.13 / 7.58 / 6.15 | 30.2 / 3.2 / 3.2       |

At 5,000 tabs the event costs varied by window shape. The activation burst stays in the first window. Metadata updates span the workspace. The structural burst moves the last tab to position 1, moves it back, closes it and creates a replacement.

| Synchronous dispatch (ms) | One group        | 200 windows of 25 |
| ------------------------- | ---------------- | ----------------- |
| 100 activations           | 55.5 / 0.1 / 0.1 | 0.3 / 0.1 / 0.1   |
| 100 title changes         | 0.8 / 0.1 / 0.1  | 1.9 / 0.2 / <0.1  |
| Four structural events    | 35.7 / 4.5 / 3.5 | 18.8 / 0.1 / 0.1  |

All 120 measured samples had two row renders in one React commit for a single visible activation and zero commits for an offscreen title edit. The final tab counts, active counts, first active ID, updated-title counts and position summaries agreed within each shape. The two-frame measurement showed no consistent improvement. It is sensitive to frame scheduling and cannot establish input-to-paint latency.

### Reading the numbers

- The timer starts after a synthetic populated list has been cloned. Cloning alone took 5.3–5.5 ms for 5,000 grouped tabs. Real browser reads and extension messaging remain unmeasured. Retained heap is the change in JS heap after forced GC with the fixture already allocated, before mounting the viewport.
- The shared viewport displays the first 20 titles and active flags. It subscribes to order changes. It does not run the full popup, search, drag or window layout. Burst timings exclude the following React commit.
- Current models carry actions, focus state, computed values, icon handling and other features the prototypes omit. The baseline also runs more event side effects. Only the shallow/plain comparison holds the data model and event algorithms constant. The current-to-indexed gap is an opportunity estimate. A full extension speedup remains unknown.

## Before migrating

1. Connect the indexed records to a read-only slice of the real virtualized list in a local profiling build. Keep focus and selection stable by ID, including collapsed groups, filtered rows, hidden windows and transfers. Avoid maintaining two permanent sources of truth.
2. Compare against the current store through the demo adapter and browser event traces. Include a failed close, a delayed attach, a stale snapshot, private-window isolation, Safari gaps and Firefox tree visibility. Preserve foreground reconciliation. The experimental read guard conservatively rejects overlapping events and needs bounded recovery to avoid repeated full reads in busy sessions.
3. Measure browser reads, real first paint, interaction latency and retained heap with feature parity. Keep MobX if the additional savings from custom subscriptions remain small. Revisit [search scheduling](https://github.com/xcv58/Tab-Manager-v2/issues/2748) separately.

## Reproduce

Run `pnpm performance:workspace` from the root with a local Playwright Chromium installation, or set `CHROMIUM_PATH` to an installed Chrome executable. The [launcher](../packages/extension/experiments/workspace/profile.mjs) runs the [isolated profile](../packages/extension/experiments/workspace/profile.tsx) in a fresh browser with synthetic demo fixtures and intercepted page requests. Raw samples stay in `.tmp/workspace-profile/results.json`. Only aggregate measurements are recorded.
