# Editable deal stages (Pipedrive-style)

Today the five stages (New, Feasibility, Strategy, Underwriting, Decision) are hardcoded in the Deals page and deal card. This makes them customizable per company: rename, add, remove, reorder.

## What you'll get

- A **Manage Stages** button on the Deals page (board view header) that opens an editor:
  - Rename any stage inline
  - Add a new stage
  - Reorder with up/down controls
  - Delete a stage (only allowed once its deals are moved; if it still has deals, we ask which stage to move them to)
  - Reset to the BuildOS defaults
- The board columns, the stage filter dropdown, the list view "Stage" column, and the stage bar on each deal card all read from your custom stages.
- Deals still store their stage as text in `status`, so nothing existing breaks. Renaming a stage rewrites the matching deals' status so cards don't disappear.

## Technical notes

- New table `deal_pipeline_stages`: `company_id`, `owner_id`, `name`, `position`, `is_default`. Company-wide (all team members share one pipeline), RLS scoped through `user_company_ids(auth.uid())` with an owner fallback for users without a company, plus GRANTs.
- Seeding: if a company has no rows yet, the app seeds the five current defaults on first load, so existing deals keep their stages.
- New hook `src/hooks/use-pipeline-stages.ts`: `usePipelineStages()` (list + seed) and `useStageActions()` (create / rename+cascade / reorder / delete-with-reassign).
- `src/components/pipeline-stage-editor.tsx`: the dialog UI.
- `deals.index.tsx` and `deals.$dealId.tsx` swap their hardcoded `STAGES` / `PIPELINE_STAGES` arrays for the hook; stage colors become a stable hash-based accent so new stages get a color automatically. Dashboard pipeline grouping follows the same list.
- Homeowner journey view and the roadmap phases are untouched (those are the 6-step build journey, not pipeline stages).
