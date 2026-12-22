# CMS Admin instructions

When checked out inside the Natural Farming Vietnam workspace, also follow `../AGENTS.md` and its task-specific rules.

- Use pnpm 9.15.9 and `pnpm-lock.yaml`. Follow the development guide for Node versions and the Passenger build.
- Use the existing same-origin BFF and encrypted HttpOnly session cookie. Keep OAuth tokens and secrets on the server. Leave permissions and business decisions with Core. Preserve the separate scope of Farmer Web requests.
- Keep the QueryClient scoped to the current session. Store applied navigation and filters in the URL, and keep drafts in forms. Update or invalidate affected queries and discard stale responses when session or record identity changes.
- Check identity, capability, and version before writes. When a mutation has an unknown outcome, reconcile it against the original record and intent before any user-initiated retry.
- Compose from UI Foundation and Mantine 8, with scoped CSS where needed. Reuse `lib/admin-date.ts`, `lib/phone-number.ts`, and `PhoneInput` for matching use cases. Leave browser-based UI verification to the user unless they explicitly request it.
- Run affected tests with `pnpm exec vitest run` and the relevant test paths. Pushing to `dev` starts the [GitHub Actions test deployment](.github/workflows/deploy-test.yml).

[Source and UI Foundation guide](docs/admin-frontend.md) · [Development and deployment](docs/development.md)

## Before commit and push

- Install the [pre-commit hook](docs/development.md#local-development) once per clone. Before committing, inspect staged and unstaged changes, run `pnpm format:staged`, review the staged result and run both `git diff --check` and `git diff --cached --check`.
- Run focused Vitest tests for affected behavior and callers. Update fixtures and expectations with feature changes. Run `pnpm typecheck` for TypeScript changes and the relevant deployment tests for script or workflow changes.
- Before pushing, inspect every outgoing change against the target branch, including earlier unpushed commits. Run `git diff --check <target>...HEAD`, `pnpm exec prettier --check` on changed supported files and `pnpm exec eslint` on changed JS and TS files. Recheck affected tests across the full outgoing diff.
- Fix known failures before pushing. Do not bypass hooks or weaken CI checks. Leave the full suite to CI unless requested or required by the release procedure. Report checks run and anything pending in CI.
