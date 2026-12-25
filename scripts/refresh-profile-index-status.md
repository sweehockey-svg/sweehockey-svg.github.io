# New profiles, saved current status and leadership (pilot)

This fourth export job runs daily at 20:40 UTC (21:40 Swedish winter time).
After activation it refreshes the public official Winter registrations, Free
Agent status and verified captain data every day. Monday and Thursday it
also attempts to discover up to eight new players and four new Swedish clubs.
The existing source import and other snapshot jobs are unchanged. Shared
concurrency prevents simultaneous writers.

Before the quota restart and explicit activation the scheduled job runs
offline tests only. Manual live runs are available after December 28, 2026,
with publishing off by default. It reuses the existing database secret,
anonymous role, and bounded read-only public queries. No database writes.

## Discovery

- Only Swedish, Norwegian and Danish public profile-catalog identities are
  considered. A duplicate SportsGamer player ID is deferred to manual review.
- A complete saved profile and its stable key are published together; Swedish
  players must additionally exist in the public Swedish directory cache.
  Direct hash routes and PK hints work without a name alias. No new name
  alias is assigned until a full collision review; existing aliases are
  not reassigned.
- New Swedish club profiles must have a unique canonical club identity and
  matching tournament evidence. The team index, mobile/desktop laghistorik
  listing, and club snapshot are updated in the same commit.
- Discovery is deliberately bounded. Unresolved new identities are not
  published; no existing profile is deleted.

## Current status and captains

- Official registration data comes from the same public SportsGamer
  roster tables and public qualifiers/divisions as the site. Stable SG ID
  matches must be unique at the highest priority. Local club links require
  verified canonical tournament evidence or the same current name and ID.
- Current team membership takes precedence over active public Free Agent
  listings. An absent/ambiguous registration is unknown, not "no team".
  Expired FA entries are omitted; no contact or account details exported.
- Official roster, current-status and compact history Winter blocks stay
  in sync. The status/roster coverage checks reject large drops.
- Captain rows require the exact matching club and tournament name. An
  unresolved or older leadership record does not replace a saved record.
  Existing approved images stay intact. Status snapshots are partial.

## First live test

1. Confirm quota restoration. Manually run with group new, pilot checked,
   publish unchecked (up to two players and one club).
2. Separately run group status in dry-run mode. Review coverage, duration
   and skip counts. Query/schema or identity errors retain all old files.
3. Test manual publication after reviewing results and verify actual
   site pages, including mobile/desktop laghistorik and Free Agents.
4. Only after successful live verification set the repository Actions
   variable `SEH_INDEX_STATUS_AUTO_PUBLISH=true`. Remove it to stop
   scheduled database calls. Scheduled discovery is limited to Mon/Thu.

Full Free Agent ads/contact information, private account data, approved
portrait changes, non-Winter current leagues, teammates/milestone snapshots,
and refresh of the historical laghistorik listing for existing clubs are
not covered by this job. Live database permissions, schemas, query timing
and deployment remain unverified.
