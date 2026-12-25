# Public extras refresh (pilot)

This is the fifth guarded export job. It is scheduled daily at 21:15 UTC
(22:15 Swedish winter time). The schedule performs offline tests only until
`SEH_EXTRAS_AUTO_PUBLISH=true` is set after live verification. All database
reads use the existing secret and bounded anonymous read-only transactions.
The same shared concurrency group prevents simultaneous repository writers.

- Public Free Agent listings: public gamertag, structured position/level
  tokens, listing date, expiry and latest ECL context. Known profile keys
  and public directory/ranking snapshots supply the career stats. Manual
  and unlinked entries have no unverifiable profile link. Do not copy
  contact information, availability or message fields into permanent
  Git history. Expired listings are excluded by exporter and browser.
  An empty verified listing is valid.
- Public teammate lists: use the same top-five RPC as the website, four
  players per SQL batch. Active Winter profiles rotate over seven days,
  other profiles over 28. Existing resolved lists are preserved if
  identity or coverage fails. Each of the 16 existing shards keeps its
  other entries. New known profiles get entries when their bucket runs.
- The public milestone component already computes career milestones from
  each saved profile's directory and history; the profile job updates
  those inputs. No separate database query is necessary.
- Weekly (Sunday) refresh of combined desktop/mobile laghistorik for
  existing Swedish clubs, using the same public views as the site.
  Non-Swedish support rows and Winter blocks are preserved. Identity and
  coverage checks stop unintended drops. The mobile sort/date and
  season-label tie-break matches the previously saved summary.
- Desktop and mobile FA views prefer the GitHub export. Until it exists,
  both use the earlier partial saved FA status and mark it unverified.
  The explicit `?historySource=supabase` live view still retrieves live
  public listings; sign-in, approval and self-service remain in Supabase.

## First live test

1. Confirm the Supabase quota has really reset. Run group fa manually,
   publish unchecked. Review the structured data coverage.
2. Run group teammates with pilot checked, publish unchecked (four active
   players). Then test a full rotation before enabling schedules.
3. Run group history in dry-run mode separately and check the coverage,
   timing and expected mobile/desktop team counts.
4. Only after validation, run each group with publish checked and inspect
   the site and Pages deployment. Set `SEH_EXTRAS_AUTO_PUBLISH=true` for
   daily FA/teammates and weekly history; remove it to stop scheduled
   database calls.

No direct private account data is exported. Live SQL schema, runtime,
quota consumption and Pages deployment are unverified before the first
live tests. Public FA contact/freetext is intentionally not exported.
