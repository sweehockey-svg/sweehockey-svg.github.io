# Public snapshot refresh (pilot)

SportsGamer's existing statistics import is unchanged. This job reads public fields
from Supabase using the existing `SUPABASE_DB_URL` Actions secret, in a read-only
transaction with the anon role. No new connection secret is required.

The scheduled run is at 22:45 UTC (23:45 Swedish winter time). Before 2026-12-28
it only runs offline tests. After that date it validates an export without
writing files unless publishing is explicitly enabled.

## First live test

1. After the quota has reset, open Actions → Refresh public website snapshots →
   Run workflow on main, leaving publish unchecked.
2. Check that the public export validation succeeds. If the anon role or a column
   is unavailable, investigate; don't grant broad access or disable the guard.
3. Review the intended changes. Run again with publish checked, then check the
   Pages build and actual website data.
4. Only after successful verification, set the Actions repository variable
   `SEH_SNAPSHOT_AUTO_PUBLISH` to `true` for scheduled publication. Remove it
   or set it to false to return to dry-run mode.

The job rejects missing datasets and large row-count drops (including by
division/league), does not commit after a failed validation, and never force
pushes. If the Pages build cannot be verified, the job reports a failure.

## Pilot scope

- Current Winter season: public matches, standings, metrics and transfers.
- Winter transfers and official roster snapshots.
- Global search league/competition/news catalog and published news fallback.

Player profiles, the Swedish player directory, team profiles, ranking, records,
historical season snapshots, and the remaining fallback datasets are unchanged.
The source queries and real database permissions have not yet been live-tested.
