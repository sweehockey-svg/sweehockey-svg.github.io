# Weekly directory, ranking and recordbook refresh (pilot)

This is separate from the daily Winter export. It runs Sundays at 22:55 UTC
(23:55 Swedish winter time) and shares its concurrency group with that job.

- Swedish directory: update the 1,357 existing saved identities by stable player
  key, retain approved images, status metadata and every existing route, including
  direct hash routes. Unknown/new identities are deliberately not published here:
  a complete profile and unambiguous routing must be prepared first.
- RP ranking: fetch the existing public website endpoint once; keep only players
  in the saved Swedish directory and validate identity and ranking coverage.
- Recordbook: use the same public RPCs as the website; whitelist only public
  fields and validate against the previous 21 files. Career and match/DIM/fun
  groups run separately in bounded read-only anonymous SQL transactions.

All 23 files are validated before the job commits anything. No forced pushes.
No database changes. Row/identity losses above the guards stop the export.
The database schema and RPC performance have **not** yet been live-tested.

No Supabase calls before December 28, 2026. After the quota resets:
1. Run the workflow manually on main, publish unchecked, group `directory`.
2. Run `career` and `match` independently in dry-run mode. Review durations,
   validation results and Supabase usage.
3. Only after verification, run with publish checked. Verify the Pages deployment
   and actual website values.
4. Set `SEH_DIRECTORY_RECORDS_AUTO_PUBLISH=true` in Actions repository variables
   for scheduled publication; remove it to revert to dry-run.

Individual player/team profile histories, current-status snapshots, merits and
new profile generation are intentionally unchanged. They require a separate
identity-aware refresh; do not rebuild their history by gamertag or blindly
replace alias-aware results.
