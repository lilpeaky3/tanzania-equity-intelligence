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
