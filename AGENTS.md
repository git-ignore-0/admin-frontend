# CMS Admin instructions

When checked out inside the Natural Farming Vietnam workspace, also follow `../AGENTS.md` and its task-specific rules.

- Use Node 22 from `.nvmrc`, pnpm 9.15.9 and `pnpm-lock.yaml`. Follow the development guide for Node versions and the Passenger build.
- Use the existing same-origin BFF and encrypted HttpOnly session cookie. Keep OAuth tokens and secrets on the server. Leave permissions and business decisions with Core. Preserve the separate scope of Farmer Web requests.
- Keep the QueryClient scoped to the current session. Store applied navigation and filters in the URL, and keep drafts in forms. Update or invalidate affected queries and discard stale responses when session or record identity changes.
- Check identity, capability, and version before writes. When a mutation has an unknown outcome, reconcile it against the original record and intent before any user-initiated retry.
- Compose from UI Foundation and Mantine 8, with scoped CSS where needed. Reuse `lib/admin-date.ts`, `lib/phone-number.ts`, and `PhoneInput` for matching use cases. Leave browser-based UI verification to the user unless they explicitly request it.
- Run affected tests with `pnpm exec vitest run` and the relevant test paths. Pushing to `dev` starts the [GitHub Actions test deployment](.github/workflows/deploy-test.yml).

[Source and UI Foundation guide](docs/admin-frontend.md) · [Development and deployment](docs/development.md)

## Before commit and push

- Before editing, inspect `git status -sb -uall`, staged and unstaged diffs. Preserve user edits and untracked files. Never discard changes or overwrite custom hooks.
- Leave verified changes in the working tree for review. Obtain explicit authorization for each action before committing, amending, pushing, merging, rebasing, opening a PR or deploying. Permission to commit never authorizes a push.
- Follow [Git checks](docs/development.md#git-checks). Verify the active hook, stage only approved changes, run `git hook run pre-commit`, inspect the resulting staged and unstaged diffs and run both whitespace checks. Never bypass hooks or weaken CI gates.
- Run `pnpm exec vitest run` with focused test paths for affected behavior and callers. Update fixtures and assertions with feature changes. Run `pnpm run typecheck` for TypeScript changes and the relevant script tests for Git, workflow or deployment changes.
- Before an authorized push, refresh the target, review all outgoing commits and their complete diff, then follow the [Git checks](docs/development.md#git-checks) to verify the launcher and run `pnpm run check:commit origin/dev` for dev. If the manifest differs, run the script directly from HEAD. Rerun focused tests across the full outgoing range. Fix failures and repeat review if HEAD changes.
- Report the diff, actual results, risks and pending checks. Leave the full suite and build to CI unless separately requested. Never infer CI success from local checks.
