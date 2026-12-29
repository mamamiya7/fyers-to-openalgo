# FYERS to OpenAlgo

Move selected watchlists, saved chart layouts and drawings from FYERS Web into local OpenAlgo. Chrome checks the saved result and downloads two private JSON files. No API key or manual copy and paste.

**[Download the Chrome ZIP](https://github.com/mamamiya7/fyers-to-openalgo/releases/download/v0.7.0/FYERS-Drawings-OpenAlgo-0.7.0-chrome.zip)** · [OpenAlgo setup](#openalgo-setup) · [Troubleshooting](#troubleshooting)

**Works with standard local OpenAlgo.** Install the extension, choose your lists once, then launch with one click from FYERS Settings → Charts. Independent community preview for desktop Chrome. Unaffiliated with FYERS and OpenAlgo.

## First run

1. Extract the **Chrome ZIP** into a folder you will keep. In Chrome, open `chrome://extensions`, enable **Developer mode**, select **Load unpacked** and choose the folder containing `manifest.json`. Pin the extension. The green GitHub Code download is for development.
2. In the same Chrome window sign in to [OpenAlgo Trading](http://127.0.0.1:5000/trading) and [FYERS Trader](https://trade.fyers.in/). Use English and normal zoom. Leave the watchlist sidebar visible and close other dialogs in Trader.
3. Setup opens on installation. To reopen it, right-click the pinned extension and select **Options**. Choose **Check setup & find watchlists**. The check opens Workspaces in a temporary OpenAlgo tab and reads just the watchlist picker in the most recently used Trader tab in this window. Wait for both results.
4. Select your own lists and click **Save settings**. If FYERS mixes in market lists, leave them unchecked. You can also enter exact names, one per line. All layouts stay in scope. For example, five lists and 38 saved chart panes mean 38 chart captures.
5. Save any pending edits. In [FYERS Web Home](https://fyers.in/web/home), use dark mode, open **Settings → Charts**, leave the dialog visible and **click the pinned extension once**. Keep the new scan tab active. Allow the downloads if Chrome asks.

> The extension replaces your clipboard and temporarily switches off Chart Autosave across FYERS tabs. Avoid other chart edits and clipboard use during a run. It restores the switch on exit. Check it manually if Chrome crashes or the extension reports SOS. Stop before import to cancel. Keep both JSON files private.

### What happens after the click?

The extension reads each chosen watchlist once and opens each saved layout to capture the displayed charts. It checks destination capacity and conflicts, confirms the source download, creates missing lists and workspaces, then opens a fresh Trading tab and compares the saved data with the conversion. The final download contains the verification results. **OK** on a full run means both downloads and verification succeeded.

The saved-chart workflow has completed a live migration with checkpoint recovery on one account. The new standard workflow has automated tests, an offline replay and a synthetic Chrome storage check. A full live run on an unmodified installation remains untested. Saved data checks cannot guarantee identical appearance or available price history. Try this on a test installation first. Keep your original charts.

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

For upgrades, replace files in the same unpacked extension directory, then reload it at `chrome://extensions`. Keep your private backups. Recheck the saved scope after an upgrade.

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
