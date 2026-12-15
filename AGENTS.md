# CMS Admin instructions

When checked out inside the Natural Farming Vietnam workspace, also follow `../AGENTS.md` and its task-specific rules.

- Use pnpm 9.15.9 and `pnpm-lock.yaml`. Follow the development guide for Node versions and the Passenger build.
- Use the existing same-origin BFF and encrypted HttpOnly session cookie. Keep OAuth tokens and secrets on the server. Leave permissions and business decisions with Core. Preserve the separate scope of Farmer Web requests.
- Keep the QueryClient scoped to the current session. Store applied navigation and filters in the URL, and keep drafts in forms. Update or invalidate affected queries and discard stale responses when session or record identity changes.
- Check identity, capability, and version before writes. When a mutation has an unknown outcome, reconcile it against the original record and intent before any user-initiated retry.
- Compose from UI Foundation and Mantine 8, with scoped CSS where needed. Reuse `lib/admin-date.ts`, `lib/phone-number.ts`, and `PhoneInput` for matching use cases. Leave browser-based UI verification to the user unless they explicitly request it.
- Run affected tests with `pnpm exec vitest run` and the relevant test paths. Pushing to `dev` starts the [GitHub Actions test deployment](.github/workflows/deploy-test.yml).

[Source and UI Foundation guide](docs/admin-frontend.md) · [Development and deployment](docs/development.md)
