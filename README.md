# FYERS to OpenAlgo

Move your personal watchlists, saved layouts and chart drawings from FYERS Web to local OpenAlgo. Each watchlist is read once. Each saved layout becomes a workspace, with its drawings on the corresponding chart panes.

**[Download the Chrome extension ZIP · v0.7.1](https://github.com/mamamiya7/fyers-to-openalgo/releases/download/v0.7.1/FYERS-Drawings-OpenAlgo-0.7.1-chrome.zip)** · [Upgrade](#upgrade) · [Troubleshooting](#troubleshooting)

Desktop Chrome · Local OpenAlgo at `127.0.0.1:5000` · Independent community preview

**Install once, then migrate with one click.** This is an unpacked Chrome extension. No command line, API key or OpenAlgo rebuild is needed for saved charts.

## First run

### 1. Install once

1. Download the **Chrome extension ZIP** above. Extract it to a folder you will keep.
2. In Chrome, type `chrome://extensions` in the address bar. Turn on **Developer mode** and click **Load unpacked**.
3. Choose the extracted folder containing **manifest.json**. If you see another folder inside, open it first.
4. Click Chrome’s puzzle piece icon and pin **FYERS Drawings to OpenAlgo**. Look for the **F** button.

### 2. Choose your watchlists once

1. In the same Chrome window, sign in to [OpenAlgo](http://127.0.0.1:5000/trading) and [FYERS Trader](https://trade.fyers.in/). Keep the Trader watchlist sidebar visible and close any pop-ups. Use English and normal zoom.
2. Open the setup tab that appeared during installation, or right-click **F** and choose **Options**. Click **Check setup & find watchlists**.
3. Tick your personal lists, leaving broker lists unchecked. Keep **Expanded scan** off. All saved layouts are included automatically. For exactly one workspace per layout, untick **Add an “Available” view**. Click **Save settings**.

### 3. Migrate with one click

Save any chart edits first. Open [FYERS Web Home](https://fyers.in/web/home) in dark mode, open **Settings → Charts**, and leave that dialog visible. **Click the pinned F once.**

Keep the chart tab active and allow both downloads if Chrome asks. The extension uses and replaces your clipboard and temporarily disables Chart Autosave across FYERS tabs. Avoid copying or editing charts until it finishes. It restores the setting on exit. If Chrome crashes or the badge says **SOS**, check Chart Autosave.

### How to tell it worked

- Look for **Verified** and the **OK** badge. The extension checks saved data in a fresh OpenAlgo tab. **0 submitted** means no new workspaces were submitted. Matching workspaces are reused.
- Keep both private files in Downloads. **FYERS-migration-source.json** contains the capture before import. **FYERS-migration-verified.json** includes the saved result and verification report. Chrome may add a number to each filename. Never upload these files to GitHub.
- Refresh OpenAlgo and open **Workspaces** to choose a layout. Watchlists are in the separate **Watchlist** panel. Clicking **F** on OpenAlgo only verifies a previous transfer.

## Upgrade

Keep your backups and finish any running transfer. Extract the new Chrome ZIP and replace the files **inside your existing extension folder**, keeping `manifest.json` at the same level. Open `chrome://extensions`, click **Reload** on the extension, and check your selections in **Options**.

## What changed in v0.7.1

OpenAlgo can redirect **Trading** to **Charts**. Setup, migration and verification now accept both pages on the same local installation. This fixes the “Local OpenAlgo trading page required” error.

The fix completed a live transfer and verification with existing workspaces on an extended installation. Standard OpenAlgo has automated tests, an offline replay and a synthetic Chrome storage check. A live first import on an unmodified installation remains untested. Verification checks saved data. Appearance and price history can still vary.

## OpenAlgo setup

**No patch, command line or rebuild is required for saved charts.** Use a recent local OpenAlgo installation with Trading → Workspaces, workspace JSON import/export and native watchlists. The reference version is [OpenAlgo d043002](https://github.com/marketcalls/openalgo/commit/d043002c976089f16d903448eb170219d27e2c14). The setup check validates the signed-in workspace list before migration.

Sign in at [127.0.0.1:5000/trading](http://127.0.0.1:5000/trading) in the Chrome profile you plan to keep using. Workspaces are local to that profile and site. Stay signed in to the same account throughout. Refresh older Trading tabs after a successful migration. You can open your layouts from **Workspaces** even with the extension disabled.

### When a contract has expired

Standard OpenAlgo may refuse to open an entire layout if one instrument or its price history is unavailable. We preserve the original grids, symbols and drawings. For mixed layouts, the default **Available** option also creates a separate workspace containing just the matched panes in one row. These extra views are independent copies and count toward the workspace limit. They do not change drawing totals or trigger additional scans. Turn this option off for exactly one workspace per layout. A symbol match cannot guarantee usable price history. If no symbols match, the original is saved for export only.

### Scope

Standard mode transfers watchlists and the charts saved in each layout. Symbols you might have viewed in the past on the same pane are outside this scope. The experimental expanded scan depends on an extended frontend and stays off. Existing extended installations are detected automatically. Standard users can ignore the developer patch in the source repository.

## Troubleshooting

| What you see | Next step |
| --- | --- |
| No watchlists found | Show the sidebar and close menus in Trader. Retry or enter exact names in Options. |
| Missing workspace support | Check that Trading has a Workspaces button and sign in again. Use the supported local address. |
| Wrong launch page | Click the extension on FYERS Web Home with Settings → Charts open. A click on OpenAlgo Trading only verifies. Other pages show history. |
| List or workspace conflict | Compare the existing data with your source. The utility refuses conflicting names. A retry checks existing saves before creating missing ones. |
| Import interrupted | Keep the same account and source. Check Chart Autosave. Relaunch from Charts. See [continuation rules](#continuing-a-saved-chart-import). |
| FILE or missing backup | Open Options → Run history & backups and save the verified file. Check Chrome downloads and free space. |
| PART or inactive charts | Review unavailable symbols and deferred layouts in the backup. Expired contracts may have no candles. |
| Drawing offset error | Check your exchange session dates. Replace the bundled calendar in Advanced settings if necessary. |

## Local OpenAlgo chart addresses

Some installations redirect `/trading` to `/charts` after the toolbar loads.
The extension accepts either path on `http://127.0.0.1:5000` so the first check
and the later export use the same browser storage. A toolbar click on an OpenAlgo chart
starts verification only. See `extension/openalgo.js`, `extension/run.js`,
`extension/options.js`, `extension/worker.js`, `extension/lists.js` and
`extension/standard.js`. The injected functions check the address again
because navigation may occur between commands.

## First-run selection and safety

`extension/worker.js` opens setup on installation and requires a saved scope before migration. `extension/options.js` checks compatibility and requests only the list names and counts through `extension/fyers.js`. Accounts can mix broker and personal lists, so new installations require an explicit selection. Advanced settings offer all eligible lists, an expanded scan and legacy single-list mode. Full migration checks compatibility again before the first capture.

## Inventory and capacity

The first pass reads each counted picker row. Before switching lists,
`extension/fyers.js` waits for a stable header that matches the picker so a
loading placeholder cannot become the list restored after capture. The prefix filter excludes names beginning with a dash and space. FYERS
also supplies lists with ordinary names. To prevent a broader scan, use
the watchlist picker for your personal lists. This is a name filter and
cannot prove who created a list. A manually named list with the same prefix
is also excluded. Check Options if your picker uses a different convention. FYERS can show large market
lists alongside personal lists. When the list count, name length or item
count exceeds OpenAlgo's limits, the extension downloads an inventory
with list names, counts and layout labels. No drawings have been captured
at that point. Check `raw.inventoryOnly` and `raw.listCatalog` in that file.
To migrate a subset, set the exact names in Options, one per line. This
keeps the full layout scan and the native per-instrument drawing model.
A name that disappears stops the run. Clear the prefix filter to include all picker rows.

## Watchlists and saved charts are independent

`extension/migration.js` records `raw.drawingScope` in each new backup.
The default `saved` mode takes one snapshot of watchlist membership and
order. It opens each layout once and reads its saved panes without
selecting any watchlist instruments. `extension/fyers.js` rechecks only
the layout catalog at the end. The destination check compares the saved
lists with the initial snapshot. Avoid editing the source during a run.

The optional extended-frontend `expanded` mode also steps through each distinct watchlist
instrument per pane to find drawings that are hidden on other symbols.
It rechecks the source lists at the end. Earlier backups without the
scope field retain this interpretation. Resume never mixes the two modes.

## What gets preserved

- Each counted FYERS list becomes a native OpenAlgo watchlist with its name
  and ordered instruments, including empty lists. Limits are 50 lists, 250
  symbols per list and 64 characters per name. Existing lists keep their
  contents. A name clash, order conflict or insufficient capacity stops the run.
- Each saved layout gets its own named workspace. Repeated names use the
  picker label to distinguish all layouts with that name. Grid positions, spans,
  relative sizes, pane symbols and intervals come from the saved layout.
  Pane borders are estimated from screen bounds. Ambiguous active pane
  selection defaults to the first pane and is recorded in the backup.
- Each pane retains its own drawing set. The default reads only the symbol
  saved in that pane. Equal drawing IDs in different panes stay separate.
  Totals count occurrences across charts. To check drawings on other
  symbols, explicitly enable the expanded scan in Migration settings.
- The extension cannot discover an instrument absent from the lists and
  never displayed on the saved pane. FYERS must expose the counted list
  picker, grid bounds, symbol labels and drawing counts. Synchronized symbol
  changes, ambiguous identities and unsupported shapes can interrupt a scan.
  Chart style defaults to candlesticks, with sync off. Indicators, chart
  themes, groups, alerts, linked editing and exact pixel styling do not transfer.
- The utility uses known exchange mappings and exact broker ticker matches
  in local OpenAlgo search. Check Options for explicit overrides. It never
  invents a derivative expiry. Standard mode keeps the original unresolved layout contracts for export. A missing watchlist instrument still blocks the transfer. On extended builds in personal mode, the companion frontend can retain
  original unavailable tickers as inactive panes. See below for details.
  Older extended builds defer such layouts to the backup, with the original pane
  captures only and no watchlist scan in deferred layouts. The indices
  are in `raw.deferred`. **PART** means partial migration. A missing
  watchlist instrument blocks the import. On extended builds in all-list mode any unresolved
  contract blocks creation. Even an exact mapping requires
  OpenAlgo history when a displayed chart opens. Limits include 16 panes,
  5 MiB per workspace, 100 saved workspaces and native library constraints.

## Extended frontend only · inactive contracts

A missing contract in the current OpenAlgo symbol master must never change
the layout's meaning. On a frontend advertising `data-unavailable-panes`,
`extension/migration.js` retains its FYERS ticker, interval, grid position,
original drawing document and all selected watchlist drawing sets. See
`raw.unresolved` for tickers and `verification.unavailable` for the
affected panes. Verification compares the saved source label and documents.
It cannot verify price data or render candles for a missing instrument.

The companion change in `community/openalgo.patch` validates the explicit
`fyersUnavailableV1` label in `frontend/src/lib/trading/workspaceState.ts`.
`frontend/src/lib/trading/terminal.ts` leaves that pane without a live
symbol until an instrument is selected. `frontend/src/components/trading/ChartPane.tsx`
displays the label. Choosing a live instrument loads its drawings from that
pane and changes the displayed symbol on save. Keep the source backup.
If an exactly matched instrument has no history at its saved interval,
the terminal keeps the imported pane and displays a history warning. It
retries history when reopened. The chart remains inactive without bars.

## Continuing a saved-chart import

`extension/migration.js` can continue a partially submitted saved-chart
import on the next launch within 30 minutes. It requires the same explicit
list selection, fresh inventory, layout labels and calendar, no custom
mappings, and at least one matching newly saved workspace. It reconstructs
the import plan from the complete local snapshot and checks existing
exports before creating anything missing. Keep the source account and
drawings unchanged until completion. This path never uses expanded captures.

## Verification and recovery

The first download, `FYERS-migration-source.json`, includes the raw capture,
converted workspaces, mapping, destination list snapshot and workspace names
on a successful preflight. A partial backup can contain just the captured
source and diagnostics. A confirmed download is required before writing.
The extension reuses matching saved data, refuses to overwrite conflicts and
never deletes user data. Imports are sequential. A later failure can leave
earlier creations in place. Verify the saved state before rerunning.

The final `FYERS-migration-verified.json` contains the saved exports, list
readback, drawing counts, conversion notes, timestamps, prices and checks.
**OK** requires a fresh destination read and both download confirmations
for a full run. **FILE** means the verified download needs attention.
**ERR** means stopped. **SOS** means check FYERS Chart Autosave. The
extension keeps one current capture and eight recent status summaries.
Closing the progress page or reloading the extension can interrupt a run.
Full migrations start from a fresh inventory. For explicitly selected lists
on a compatible frontend, the next expanded scan can resume an interrupted expanded scan
within two hours. The extension requires identical list membership, order,
layout catalog and pane tickers and intervals. It rechecks the original
symbol and matches a nonempty drawing set on each pane before reusing its
remaining captures. Keep the same account and leave drawings unchanged
during this window. The backup reports `raw.reused` and `raw.resumedFrom`
when captures were reused. Completed migrations always start fresh.

## Dates, prices and drawing support

The calendar contains a reference IST session schedule from 2021-09-01
through 2026-12-29, including special sessions and extended closes. Check it
against your instrument and feed. Replace it in Options if necessary. Use a
CSV with the header `date,open,close`, for example
`2025-01-02,09:15,15:30`. Cover every traded session crossed by nonzero bar
offsets. Missing dates inside a schedule cannot be detected automatically.
The tool rejects unresolved offsets and incompatible market hours. Verification
checks the converted output against the saved export. It cannot guarantee
source calendar correctness or identical visual rendering.

| FYERS drawing | OpenAlgo representation |
| --- | --- |
| Trend line, vertical or horizontal line, horizontal ray, brush, rectangle | Editable chart drawing |
| Extended rectangle | Two Fib levels at the original boundaries |
| Parallel channel | Disjoint channel with a calculated fourth corner on a linear scale |
| Disjoint angle | Three-handle polyline |
| Long and short positions | Annotations using validated tick settings |
| Anchored VWAP | HLC3 anchor. The curve depends on price and volume history |

For a two-handle position, the converter takes the first price as entry
and the second time as the end. It checks the stop and target amounts
against the risk inputs and retains the second cursor price in the backup.
A single brush point becomes a zero-length stroke at the original coordinates.
Other tools or ambiguous coordinates stop conversion before import. Alerts,
studies, groups and every formatting detail are outside scope.

## Standard workspace storage

`extension/standard.js` uses the same Apache-2.0 OpenAlgo Charts 2.7.5 workspace library as the reference installation. The distributed files are the package's standalone base and workspace scripts, renamed `oa-charts.js` and `oa-workspace.js`. See `extension/oa-license.txt` and `extension/oa-notice.txt`. No code is downloaded at runtime.

The standard Import button also tries to load price history, which can prevent older layouts from being stored. The extension uses the library's create-only document import and checks the current account, revision and existing records before each append. It leaves the active workspace unchanged. `extension/run.js` reopens Trading and verifies using the regular Export JSON control. `extension/migration.js` keeps original layouts separate from optional views and omits extended pane settings. Existing data conflicts stop the run.

## Privacy and permissions

For standard mode the isolated adapter checks the current user via the local OpenAlgo session-status endpoint. The response can contain an API key. The adapter uses only sign-in status and account identity, never sends the response to the extension page and never saves the key. An account comparison value lasts only for the current run. No account name is added to backups by this check.

The extension reads the selection through the browser clipboard. Clipboard
history may retain copies. The temporary active-tab grant allows a screenshot
of the FYERS settings switch. The screenshot is discarded. Script permissions
cover FYERS Trader and loopback HTTP. The adapter checks the exact local
origin and path. Chrome's [downloads permission](https://developer.chrome.com/docs/extensions/reference/api/downloads)
allows managing downloads. This tool queries only the ID of its own backup.
Local storage keeps settings, recent status and capture data. No telemetry or
remote upload is built in. Treat all JSON exports as private.

To report an issue, include the extension version, browser version, failing
stage and anonymized counts. Remove account details, chart text and symbols.
Never attach credentials, real watchlists, backups, browser profiles or
uncropped screenshots to a public issue.

## Build and test

Use Node.js 22 or later and Python 3.10 or later. The extension needs no npm
install. Run from this directory with a new build directory.

```sh
node --test *.test.cjs
node build-extension.cjs community/sessions.csv build
python community/release.py dist
```

The source package contains the companion patch and simulated browser tests.
Only contributors testing expanded scans need the optional patch. In a compatible OpenAlgo development checkout run its
terminal drawing, workspace state and menu tests before deployment. Test
the whole workflow with non-production data before community distribution.

## Separate watchlists, layout slots and instrument drawings

`extension/fyers.js` inventories lists and reads pane boundaries and original
symbols. `extension/migration.js` uses layout label, pane index and the full
instrument identity so crossing watchlist membership cannot combine drawings.
`extension/lists.js` uses the native create-only path with the local session
and CSRF protection. `extension/openalgo.js` imports through the workspace file
control and reads the exported JSON. `extension/run.js` owns backup and status.

The optional OpenAlgo change in `community/openalgo.patch` uses an opt-in serialized
`instrumentDrawingsV1` pane setting so the version 1 parser preserves inactive
sets. `frontend/src/lib/trading/workspaceState.ts` validates each set and
hydrates a detached per-pane store. `frontend/src/lib/trading/terminal.ts`
writes the current chart normally and saves the other documents separately.
Device captures omit the extra setting. `frontend/src/components/trading/WorkspaceMenu.tsx`
advertises support. Never edit and re-save these workspaces on an incompatible
build. The backup stays private and is excluded from release packaging.
