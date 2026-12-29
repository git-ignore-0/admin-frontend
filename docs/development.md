# CMS Admin Development and Deployment

Run commands from the root of the `admin-frontend` repository. Use the Node 22 version in `.nvmrc` and pnpm 9.15.9 for development and CI checks. Passenger and its build use Node 20. Use Node 20.19 or later within that major for packaging to satisfy the locked tools. Both jobs use the pnpm version in `package.json`.

## Local Development

```bash
test -f .env.local || cp .env.example .env.local
pnpm install --frozen-lockfile
```

Follow [Git checks](#git-checks) to enable the hook before your first commit.

Fill in `.env.local` using the [example configuration](../.env.example). Set `AUTH_ORIGIN=http://127.0.0.1:8000` and `ADMIN_ORIGIN=http://localhost:3001`. Set `ADMIN_OAUTH_CLIENT_ID`, `ADMIN_OAUTH_CLIENT_SECRET`, and `ADMIN_SESSION_SECRET`, using at least 32 random characters for the session secret. Use HTTPS origins when deploying. Set `PUBLIC_FE_ORIGIN` to the storefront origin for order sharing links and the sign-in link in the message for a new customer; without it that message has no link.

Create a confidential OAuth client in [Django Core](https://github.com/git-ignore-0/backend/blob/dev/docs/development.md) with the Authorization Code flow, PKCE S256, and callback `http://localhost:3001/api/auth/callback`. CMS Admin requests the `profile email content:manage` scopes. The test account must be active and belong to `website_admin`.

```bash
pnpm dev -p 3001
```

## Git checks

Run `git status -sb -uall`, `git diff` and `git diff --cached` before editing. Check `git config --show-origin --get core.hooksPath` and inspect the active hooks directory (default `.git/hooks`). With no custom hooks, run `pnpm run hooks:install` once per clone and verify the path is `.githooks`. Otherwise integrate [pre-commit](../.githooks/pre-commit) into the existing hook.

After review and authorization, stage only the intended files. Run the following checks and inspect the formatted result before committing.

```bash
git hook run pre-commit
git status --short
git diff
git diff --cached
git diff --check
git diff --cached --check
```

The hook stops if a staged path or tool configuration has `assume-unchanged` or `skip-worktree` set. Inspect those flags with `git ls-files -v`. Review unstaged or untracked configuration before continuing, including nested lint and formatting rules. Keep unrelated edits separate.

The hook uses lint-staged to format eligible staged files and lint JS and TS. It hides unstaged hunks in partially staged files and treats bracketed paths literally. Avoid editing files while it runs. If restoring local changes conflicts, inspect the diffs and lint-staged backup before retrying. Run `bash tests/git-checks.test.sh` for Git tooling changes. The test uses a disposable clone.

Before a separately authorized push to dev, review all outgoing commits and rerun focused tests for the entire range. Substitute the actual remote and target for other branches.

```bash
git fetch origin
git status -sb
git log --oneline origin/dev..HEAD
git diff origin/dev...HEAD
if git show HEAD:package.json | cmp -s - package.json; then
  pnpm run check:commit origin/dev
else
  script=$(git show HEAD:scripts/check-commit.sh) && test -n "$script" && bash -c "$script" check:commit origin/dev
fi
```

npm and pnpm read the local manifest to choose a command. The fallback above also works when a local edit changes that command. Both paths load the script from HEAD. A missing or empty committed script is an error.

[check:commit](../scripts/check-commit.sh) defaults to the upstream branch. It checks whitespace from the merge base to HEAD, then checks tracked HEAD files, including those marked `export-ignore`, using a temporary Git index outside the checkout. Local Git line-ending settings do not change the snapshot. First compare the installed pnpm lock in `node_modules/.pnpm/lock.yaml` with the committed lock. If they differ, check for local dependency changes before reinstalling with `pnpm install --frozen-lockfile`. The snapshot uses a fresh locked install without lifecycle scripts. It may need registry access on a cache miss. Local environment files and working-tree dependencies are not copied. Code formatting and lint errors block the check. Markdown differences warn, while tool failures block it.

For dependency reviews run `pnpm audit` and `pnpm audit --prod`. Compare production and development paths, affected versions and exposure before proposing targeted fixes. These reviews do not gate deployment.

## Checks and Build

CI requires `pnpm format:check:code`, lint, typecheck, Vitest and deployment script tests before the Passenger job can build and deploy. Markdown differences from `pnpm format:check:docs` produce a warning. Run `pnpm format:docs` to fix them. The combined `pnpm format:check` includes Markdown.

For local changes, run the [focused checks](../AGENTS.md#before-commit-and-push). The full check and build commands are listed below.

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Test the packaging and deployment scripts with local fixtures.

```bash
bash tests/prepare-cpanel-deploy.test.sh
bash tests/deploy-test-ftps.test.sh
bash tests/smoke-test.test.sh
python3 tests/test_deploy_worker.py
```

Test the standalone build with the runtime environment variables and OAuth callback configured for the same port.

```bash
cp -a .next/static .next/standalone/.next/
if [ -d public ]; then cp -a public .next/standalone/; fi
HOSTNAME=127.0.0.1 PORT=3001 node .next/standalone/server.js
```

## Production Deployment with cPanel Passenger

After the quality checks pass, run `pnpm prepare:cpanel`. The [packaging script](../prepare-cpanel-deploy.sh) uses `git archive HEAD`, builds the standalone app, and validates `cpanel-deploy-passenger.zip`.

1. Use `/home/forv3510/admin.naturalfarmingvietnam.com` as the application root and Node 20 at `/home/forv3510/nodevenv/admin.naturalfarmingvietnam.com/20`. Configure Passenger with `NODE_ENV=production` and `server.js` as the entry point.
2. Upload and extract the ZIP at the application root. Preserve `.env.local`, `.htaccess`, and `tmp/`. Restart through cPanel or run `touch /home/forv3510/admin.naturalfarmingvietnam.com/tmp/restart.txt`.
3. Check the [production login page](https://admin.naturalfarmingvietnam.com/login), static assets, and OAuth. If the browser shows `Index of /`, check routing and the Passenger error log. After the smoke test, remove the ZIP from the web root.

## Test Deployment with GitHub Actions

The [workflow](../.github/workflows/deploy-test.yml) runs on pushes to `dev` or when manually dispatched on that branch. CI runs the checks, packages the app, and uploads it over explicit FTPS on port 21. The FTPS account can access only the application root at `/home/forv3510/admin-test.naturalfarmingvietnam.com`. Runtime secrets live in `.env.local` on the host.

| Repository secret   | Value                                    |
| ------------------- | ---------------------------------------- |
| `TEST_FTP_SERVER`   | `epsilon.kc.epik.com`                    |
| `TEST_FTP_USERNAME` | `deploy_admin_test@forvietnam.org`       |
| `TEST_FTP_PASSWORD` | Password for the Admin test FTPS account |

Configure Passenger with `server.js`, `.env.local`, and `.htaccess`. Upload the [worker](../scripts/admin-test-deploy-worker.py) to `/home/forv3510/deploy-tools/admin-test/`, outside the application root. Run the following command once, then schedule it to run every minute in cron (`* * * * *`).

```bash
/home/forv3510/virtualenv/apps/nfv-core-auth-test/3.11/bin/python /home/forv3510/deploy-tools/admin-test/admin-test-deploy-worker.py
```

Before the first deployment, check that the `tmp/nfv-deploy` queue URL returns 403 or 404. Update the worker on the host before running any workflow that requires a newer worker. If the heartbeat is older than 180 seconds, check cron and, if logging is enabled, `/home/forv3510/deploy-tools/admin-test/worker.log`.

The worker installs a ZIP only when it has a `.ready.json` manifest and a matching SHA-256 checksum. An incomplete upload without a manifest stays in the queue. The worker still processes a release if CI is canceled after uploading the manifest. If a file replacement fails, rerun the full workflow and check the receipt for the new run.

The receipt confirms that the worker requested a restart. The smoke test checks that the [test login page](https://admin-test.naturalfarmingvietnam.com/login) returns HTML with a Next.js asset marker. After deployment, also verify OAuth sign-in and a CMS read and write.
