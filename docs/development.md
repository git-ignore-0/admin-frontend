# CMS Admin Development and Deployment

Run commands from the root of the `admin-frontend` repository. Use the Node 22 version in `.nvmrc` and pnpm 9.15.9 for development and CI checks. The Passenger build and cPanel use Node 20.

## Local Development

```bash
test -f .env.local || cp .env.example .env.local
pnpm install --frozen-lockfile
pnpm hooks:install
```

Run the hook installer once per clone. It sets the repository’s local `core.hooksPath` to `.githooks`. If you already use custom hooks, integrate `.githooks/pre-commit` with them instead. The hook formats staged files, lints staged JS and TS, and checks the staged diff for whitespace errors. Review any automatic changes before pushing.

Fill in `.env.local` using the [example configuration](../.env.example). Set `AUTH_ORIGIN=http://127.0.0.1:8000` and `ADMIN_ORIGIN=http://localhost:3001`. Set `ADMIN_OAUTH_CLIENT_ID`, `ADMIN_OAUTH_CLIENT_SECRET`, and `ADMIN_SESSION_SECRET`, using at least 32 random characters for the session secret. Use HTTPS origins when deploying. Set `PUBLIC_FE_ORIGIN` to the storefront origin if you use order sharing.

Create a confidential OAuth client in [Django Core](https://github.com/git-ignore-0/backend/blob/dev/docs/development.md) with the Authorization Code flow, PKCE S256, and callback `http://localhost:3001/api/auth/callback`. CMS Admin requests the `profile email content:manage` scopes. The test account must be active and belong to `website_admin`.

```bash
pnpm dev -p 3001
```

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
