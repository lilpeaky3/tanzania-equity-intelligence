# Switching on DSE data

The code and the database both refuse exchange data until every item below is done. Do not skip an item: a missing one leaves the data blocked, by design.

1. **Get written permission.** Use the request in [dse-data-rights-request.md](../data-sources/dse-data-rights-request.md). Contact the DSE Market Data Unit at `data@dse.co.tz`.
2. **Read what was granted.** Record each permission separately: analytics, display to users, redistribution, downloads. Permission for one is not permission for another.
3. **Store the signed agreement** outside this repository, because the repository is public. Note its reference number and end date.
4. **Test in a separate project first.** Import one day, compare it by hand with the official DSE daily report, and check the quarantine table is empty or explained.
5. **Record the agreement.** Run this in the database, with the real values:

   ```sql
   update public.tei_market_data_sources
      set rights_status = 'permitted',
          agreement_reference = 'AGREEMENT NUMBER',
          terms_version = 'VERSION OR DATE OF THE TERMS',
          rights_approved_by = 'NAME OF THE PERSON WHO APPROVED IT',
          rights_reviewed_at = now(),
          rights_expires_at = 'YYYY-MM-DD',
          permitted_uses = array['analytics']  -- only what the agreement grants
    where source_code = 'DSE_OFFICIAL';
   ```

6. **Connect the feed.** Set `TEI_DSE_*` and `CRON_SECRET` in the hosting settings, never in code.
7. **Watch the first week.** Compare the closing prices of five shares with the official report each day.

## What happens at the end date

Analytics views return no DSE rows from that moment, and scheduled imports stop. Stored rows are not deleted. Whether they must be deleted is set by the agreement.

## Who changed the rights, and when

`tei_market_data_rights_log` records every change and cannot be edited or erased.

## To stop at once

```sql
update public.tei_market_data_sources set rights_status = 'restricted' where source_code = 'DSE_OFFICIAL';
```
