#!/usr/bin/env bash
set -euo pipefail

target=${1:-'@{upstream}'}
head=$(git rev-parse --verify HEAD)
base=$(git merge-base "$target" "$head")
echo "Checking $head against $target (merge base $base)"
# Resolve relative paths before cd. Never inherit config from the checkout.
temp_root=$(cd -- "${TMPDIR:-/tmp}" && pwd -P)
case "$temp_root/" in
  "$(pwd -P)/"*) temp_root=/tmp ;;
esac
tmp=$(mktemp -d "$temp_root/nfv-check.XXXXXXXX")
export TMPDIR="$tmp"
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/head"
(
  # Read tracked files even when export-ignore excludes them from a release.
  # Resolve attributes against HEAD without touching the caller's index.
  export GIT_INDEX_FILE="$tmp/index" GIT_WORK_TREE="$tmp/head"
  git read-tree --no-sparse-checkout "$head"
  git diff --check "$base" "$head" --
  git -c core.autocrlf=false -c core.eol=lf checkout-index --all --ignore-skip-worktree-bits
)

installed_lock="$PWD/node_modules/.pnpm/lock.yaml"
cd "$tmp/head"
expected=$(node -p 'require("./package.json").packageManager')
actual=pnpm@$(pnpm --version)
if [[ "$actual" != "$expected" ]]; then
  echo "HEAD requires $expected, found $actual." >&2
  exit 1
fi

# pnpm 9 records the installed graph separately from the working lockfile.
if ! cmp -s pnpm-lock.yaml "$installed_lock"; then
  echo 'Installed dependencies differ from HEAD. Check pnpm install --frozen-lockfile.' >&2
  exit 1
fi
pnpm install --frozen-lockfile --ignore-scripts --prefer-offline --prod=false

pnpm run format:check:code
pnpm run format:check:docs || {
  status=$?
  if [[ "$status" != 1 ]]; then exit "$status"; fi
  echo 'Warning: Markdown formatting differs in HEAD.' >&2
}
pnpm run lint
