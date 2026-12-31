# Dashboard prototypes

`tei-dashboard-v63.html` is a standalone, clickable dashboard prototype (open it in a browser).
It uses synthetic demo data only and is not wired into the Next.js app or deployed with it.

- Loads Chart.js and the Inter font from public CDNs, so it needs internet access to draw charts.
- The waterfront photo is "Dar Es Salaam Waterfront" by David Stanley, CC BY 2.0
  (https://creativecommons.org/licenses/by/2.0/). Keep the attribution in the file and its footer.

## Versions

- `tei-dashboard-v63.html`: the base prototype.
- `tei-dashboard-v64.html`: V63 plus the V64.1 block (Financial Statements, Recommendation Centre,
  Risk and Quant, Data and Evidence, DCF/WACC, bond analytics, ratio screen). The block has a built-in
  self-check (Data and Evidence, "Run checks"; also `TEI64.selfCheck()` in the console) that compares each
  formula with a value worked out by hand. Records live in this browser only (`localStorage` key `tei-v64`).
- `tei-dashboard-v65.html`: V64.1 plus the V65 block (a market-data provider contract with a seeded
  simulated provider, quality checks, and six "Simulated intelligence" screens). V65 reads
  `window.TEI64.calc`, `judge`, `SCALE` and `WEIGHT`, so V64.1's `window.TEI64` line was extended to expose
  them (the "one-line V64.1 change" the V65 block asks for). Run its tests from Data and Tests, or
  `TEI65.runTests()` in the console. Records use localStorage key `tei-v65`.
- `tei-dashboard-v65-2.html`: V65 plus the V65.2 "3D models" block (Three.js r149 from jsDelivr; a
  "3D models" on/off setting; one animated model per page). If the library cannot load, the page
  carries on without 3D and logs one console message. Setting is stored under localStorage key `tei-3d`.
- `tei-dashboard-v65-3.html`: V65.2 plus the V65.3 welcome tour (six stops, each with its own 3D model,
- `tei-dashboard-v65-4.html`: V65.3 plus the supplied V65.4 CSP, referrer policy, hash validation, saved-trade quarantine and provider-data sanitiser. The CSP disables network connections; only the specified CDN scripts and Google Fonts are allowed.
  figure and button) on the Overview page. It needs the three small edits to the V65.2 block, which are
  already applied here. The optional "show the tour sooner" banner-height style is not included.
