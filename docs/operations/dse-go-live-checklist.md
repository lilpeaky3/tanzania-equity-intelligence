# Switching on DSE data

The code and the database both refuse exchange data until every item below is done. Do not skip an item: a missing one leaves the data blocked, by design.

1. **Get written permission.** Use the request in [dse-data-rights-request.md](../data-sources/dse-data-rights-request.md). Contact the DSE Market Data Unit at `data@dse.co.tz`.
2. **Read what was granted.** Record each permission separately: analytics, display to users, redistribution, downloads. Permission for one is not permission for another.
3. **Store the signed agreement** outside this repository, because the repository is public. Note its reference number and end date.
4. **Check a sample file.** Open Data sources in TEI and use "Check a DSE file". It applies the importer's own rules in the browser and sends nothing.
5. **Test in a separate project first.** Import one day, compare it by hand with the official DSE daily report, and check the quarantine table is empty or explained.
6. **Record the agreement.** Fill in and run [dse-agreement-record.sql](../../scripts/go-live/dse-agreement-record.sql).
7. **Connect the feed.** Set `TEI_DSE_*` and `CRON_SECRET` in the hosting settings, never in code.
8. **Watch the first week.** Compare the closing prices of five shares with the official report each day.
9. **Switch off the sample data**, as described below.

## Switching off the sample data

| Step | Where | How to undo it |
|---|---|---|
| 1. Set `NEXT_PUBLIC_TEI_SAMPLE_DATA` to `off` and redeploy the website | Vercel, website project | Remove the setting and redeploy |
| 2. Run [sample-data-hide.sql](../../scripts/go-live/sample-data-hide.sql) | Database | Run [sample-data-show.sql](../../scripts/go-live/sample-data-show.sql) |
| 3. After a few days, run [sample-data-delete.sql](../../scripts/go-live/sample-data-delete.sql) if the rows are no longer wanted | Database | Export the samples from the DSE Data Sandbox and import them again |

Step 1 alone removes samples from every page. Pages that only show samples leave the menu, and their links lead to Data sources. The list is in `apps/web/src/config/sample-data.ts`. Sample records people saved in their browser are hidden, not lost.

Investor Tools and the home dashboard run on samples only. They return once they are connected to the real feed, whose format is known only when DSE supplies it.

## How this is tested on every change

- `apps/api/tests/test_dse_go_live_rehearsal_postgres.py` runs the whole sequence on a real database: refused without an agreement, imported once, read twice without duplicates, samples hidden and deleted, and everything stopped when the agreement ends.
- `tests/no-samples` builds the website with samples off, opens every remaining page, and fails if any sample wording or price appears.
- `apps/web/src/config/sample-data.test.ts` fails if new code uses sample data without the switch.

## What happens at the end date

Analytics views return no DSE rows from that moment, and scheduled imports stop. Stored rows are not deleted. Whether they must be deleted is set by the agreement.

## Who changed the rights, and when

`tei_market_data_rights_log` records every change and cannot be edited or erased.

## To stop at once

```sql
update public.tei_market_data_sources set rights_status = 'restricted' where source_code = 'DSE_OFFICIAL';
```
