# Shared Selection Dialog Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this approved refactor inline. Steps use checkbox syntax for tracking.

**Goal:** Give Farm and Order pickers one reusable dialog/list layout while preserving existing selection and domain behavior.

**Architecture:** `DialogFrame` owns Mantine overlay layout, dismissal and focus restoration. `SelectionDialog` composes this frame with caller-provided toolbar, table content, list state, pagination, summary and actions. Existing Farm and Order controllers retain all fetching, selected snapshots, limits, eligibility, writes, verification and recovery.

**Tech Stack:** React 19, Mantine 8.3.18, TypeScript, TanStack Query, Vitest; pnpm 9.15.9.

**Spec:** Approved requirements below, from the user's instruction to implement the base and supply separate handlers while deferring selection improvements.

## Approved requirements

- Use the Farm dialog's separate header, scrolling body and footer as the visual base.
- The reusable base has no Farm/Order mode, API calls, domain types or selection owner.
- Callers supply domain content and handlers; future consumers can use other tables and actions.
- Preserve current page selection, cross-page selections, limits, pagination, existing statuses and snapshots.
- Preserve Farm immutable writes and receipt recovery; preserve Order fresh verification and cancellable reads.
- Do not add all-results selection, automatic partial-page selection, new columns, backend changes or dependencies.
- Preserve nested-filter Escape, review navigation, reopen and focus restoration.
- Leave browser verification to the user. Leave changes uncommitted unless requested.

## File responsibilities

- Add `components/dialog-frame.tsx`: reusable modal structure and existing focus return behavior.
- Add `components/selection-dialog.tsx` and its small CSS module: reusable list slots and fixed action footer.
- Adapt `components/confirmation-dialog.tsx` to use the frame without changing its public contract.
- Adapt both product picker components; remove obsolete `farm-product-picker.module.css`.
- Add `tests/selection-dialog.test.tsx`; extend existing picker tests where integration needs coverage.
- Update `docs/admin-frontend.md` with the component boundary.

## Review focus

- Closing while a nested filter is open, changing into review and reopening must not lose or trap Escape.
- Order verification remains cancellable; Farm pending mutations continue to block dismissal.
- Callback and focus refs remain caller-owned; another dialog or validation field keeps intentional focus.
- Loading, no results, errors and pagination remain outside the table's horizontal scroll region.
- Hidden/reopened pickers preserve existing lifecycle and make no additional catalog requests.

## Task 1: Shared dialog and list frame

- [x] Add contract tests for arbitrary caller content/actions, list states, pagination, closed lifecycle, controlled dismissal and return focus.
- [x] Run the tests and confirm failure because the new component is absent.
- [x] Implement `DialogFrame` and `SelectionDialog`; reuse existing overlay CSS and shared list primitives.
- [x] Adapt `ConfirmationDialog` to the frame and run selection/foundation feedback tests.

## Task 2: Picker migration

- [x] Add integration assertions that both pickers put summary/actions outside the body scroll region and keep selection handlers unchanged.
- [x] Run the new integration test against the old Order dialog to confirm the footer-layout failure.
- [x] Migrate Farm and Order to `SelectionDialog`, preserving existing controller functions and per-mode record snapshots.
- [x] Run picker, Farm UI, order-create and foundation tests; remove obsolete CSS/imports.

## Task 3: Verification and review

- [x] Update the source guide with slot ownership and the unchanged domain boundaries.
- [x] Run focused tests, lint, format and typecheck; distinguish the known baseline CSA errors.
- [x] Request a read-only whole-diff review against `fd4b540` and address verified important findings with regression tests.
- [x] Run the full suite and report exact results, limitations and Git status.

## Execution record

- Starting point: clean `dev` checkout at `fd4b540`; continue the user's existing workspace workflow.
- Approval: the user explicitly confirmed the base/handler boundary and requested implementation in this turn; selection improvements remain deferred.

- Read-only whole-diff review completed: no Critical, Important or actionable Minor findings; deferred selection changes and browser visual acceptance remain outside this refactor.

- Verification: `pnpm exec vitest run` passed all 128 files / 2,979 tests, including both picker integrations, order creation and confirmation-dialog consumers.
- `pnpm lint` passed with the existing unused `init` warning in `tests/csa-customers.test.tsx:1101`; changed TypeScript files also passed ESLint with `--max-warnings 0`.
- Prettier checks passed for changed components, CSS, tests and this plan; `git diff --check` passed.
- `pnpm typecheck` reports only the four existing CSA showcase diagnostics in `csa-rounds-preview-data.ts:219` and `csa-rounds-preview-members.tsx:138,140,222`; those files are unchanged from HEAD.
- Removed the unused Farm picker CSS file after moving its summary rule into the shared component. No references to the removed CSS remain in components or tests.
- Browser visual acceptance remains with the user. Changes remain uncommitted; no backend files or dependencies changed.

- Follow-up for the reported scrolling/corner issue: strengthened the modal content selector in `overlay-layout.module.css` so Mantine Paper display and native Modal overflow cannot override the flex shell by stylesheet order. The original Drawer selector is unchanged. Focused tests passed again (172 tests / 4 files), with formatting and diff checks passing. Source review confirms the CSS conflict and selector match; actual long-list scrolling and corner clipping still require user browser acceptance.

## Follow-up: Product row consistency

The user confirmed the Farm picker as the standard and requested continuing the visual alignment of Order creation. Keep the approved selection behavior unchanged.

- [x] Reuse the Farm thumbnail/name/detail layout in both pickers via `ProductIdentity`; keep SKU, eligibility and validation details with the callers.
- [x] Use the existing catalog image and `ProductThumbnail` variant selection in Order browse and review, with no new API or placeholder image.
- [x] Align Order skeleton row height with the Farm picker.
- [x] Observe the new thumbnail integration test fail against the old Order cell, then pass after the change.
- [x] Run the focused picker/base/confirmation tests: 173 tests / 4 files passed; changed files passed ESLint with no warnings.
- [x] Finish read-only review and the full-suite verification for the final diff: no actionable findings; all 128 test files / 2,980 tests passed.

The typecheck rerun reports the same four existing CSA showcase diagnostics and no errors in the changed files. No new CSS, copy strings, API calls or selection state were introduced for this follow-up. Browser visual acceptance remains with the user.

## Follow-up: Shared product picker toolbar

The user flagged inconsistent Refresh and search controls between the pickers. Give both dialogs the same UI while leaving search normalization, applied state, filters, pagination, selection and requests with their existing callers.

- [x] Observe regression failures for Order's missing placeholder and Farm's missing applied-query feedback.
- [x] Add `ProductPickerToolbar` with the Farm search label/placeholder, shared submit/clear controls, applied-query feedback and Refresh; delegate every operation to caller handlers.
- [x] Move common picker text to `product-picker-copy.ts`, remove unused Farm-only keys and reuse the existing placeholder source in other Farm screens.
- [x] Verify Farm clear preserves category/selection and restores input focus; verify Order refresh preserves applied page/status/search, unsent draft and selection, and clear resets only search/page.
- [x] Run both picker test files: 161 tests passed, plus changed-file ESLint and diff checks passed. Typecheck still reports only the four existing CSA showcase errors.
- [x] Complete read-only review: no actionable findings. Full-suite verification, including Refresh disabled during Order verification: all 128 files / 2,982 tests passed.

No backend, dependencies, CSS or selection improvements are part of this follow-up. Leave browser acceptance to the user and leave the new changes uncommitted.
