# Groups in the Pages section (issue #29): design note, not built

Status: skipped in the 2026-12-11 polish wave. The brief allowed the build only if a groups model already existed for links and could be reused.

## What exists today

- `worker/src/db/schema.ts` and `worker/migrations/` have no group, folder or collection table for links, files or pages.
- The closest link grouping is the free-text `utm_campaign` column on `link_clicks`. Pages (hosted HTML in `file_assets`) have no campaign field.

## Smallest version if approved

1. Migration: `asset_groups (id, organization_id, name, created_by, created_at)` and a nullable `group_id` on `file_assets` (one group per page, no nesting).
2. API: list, create and rename groups under the caller's org scope, and set `group_id` on a page the caller can edit. Reuse the org scoping helpers the file routes already use.
3. UI: a group filter on the existing Pages list using the select component already in `frontend/src/components/ui`. No new page, no redesign (issue #31 is separate).

## Decisions needed before building

- Scope: groups per user or per organization (recommend per organization, matching how pages are shared).
- Whether links join the same groups later (recommend yes: name the table `asset_groups`, not `page_groups`).
- Delete behaviour: deleting a group ungroups its pages, never deletes them (recommend, per the archive-over-delete rule).
