# Switching on DSE data

The code and the database both refuse exchange data until every item below is done. Do not skip an item: a missing one leaves the data blocked, by design.

1. **Get written permission.** Use the request in [dse-data-rights-request.md](../data-sources/dse-data-rights-request.md). Contact the DSE Market Data Unit at `data@dse.co.tz`.
2. **Read what was granted.** Record each permission separately: analytics, display to users, redistribution, downloads. Permission for one is not permission for another.
3. **Store the signed agreement** outside this repository, because the repository is public. Note its reference number and end date.
4. **Check a file from DSE.** Open Data sources in TEI and use "Check a DSE file". It applies the importer's own rules in the browser and sends nothing.
5. **Test in a separate project first.** Import one day, compare it by hand with the official DSE daily report, and check the quarantine table is empty or explained.
6. **Record the agreement.** Fill in and run [dse-agreement-record.sql](../../scripts/go-live/dse-agreement-record.sql).
7. **Connect the feed.** Set `TEI_DSE_*` and `CRON_SECRET` in the hosting settings, never in code.
8. **Watch the first week.** Compare the closing prices of five shares with the official report each day.
9. **Nothing to switch off.** Once the agreement includes `display` and 30 sessions are stored, every page reads DSE prices and the [market engine](../data-sources/market-engine.md) stops. Company figures from the engine stop too, so Company check and market-based recommendations wait for approved company reports.

## How this is tested on every change

- `apps/api/tests/test_dse_go_live_rehearsal_postgres.py` runs the whole sequence on a real database: refused without an agreement, imported once, read twice without duplicates, older test rows hidden and deleted, and everything stopped when the agreement ends.
- `tests/e2e/market-data.spec.ts` opens every page that uses prices with a feed from DSE, and fails if a page breaks or still names the engine.

## What happens at the end date

Analytics views return no DSE rows from that moment, and scheduled imports stop. Stored rows are not deleted. Whether they must be deleted is set by the agreement.

## Who changed the rights, and when

`tei_market_data_rights_log` records every change and cannot be edited or erased.

## To stop at once

```sql
update public.tei_market_data_sources set rights_status = 'restricted' where source_code = 'DSE_OFFICIAL';
```
