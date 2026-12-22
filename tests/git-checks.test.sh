#!/usr/bin/env bash
set -euo pipefail

# Exercise the actual hook in a private clone. Never stage files in the caller.
root=$PWD
tmp=$(mktemp -d)
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf -- "$tmp"' EXIT
unset GIT_INDEX_FILE GIT_DIR GIT_WORK_TREE
git clone -q --shared "$root" "$tmp/repo"
cd "$tmp/repo"
git config user.name Fixture
git config user.email fixture@example.invalid
git config core.hooksPath .githooks
cp "$root/package.json" .
cp "$root/.githooks/pre-commit" .githooks/
cp "$root/scripts/check-commit.sh" scripts/
# Model the proposed HEAD in this clone only, without creating a commit.
git add -- package.json .githooks/pre-commit scripts/check-commit.sh
tree=$(git write-tree)
original=$(git rev-parse 'HEAD^{tree}')
if [[ "$tree" != "$original" ]]; then
  git replace "$original" "$tree"
fi
ln -s "$root/node_modules" node_modules

# A literal Next.js segment must not stage its glob match. Only the staged
# part of the file is formatted. Other local work must remain untouched.
file='sample [ab].ts'
printf 'export const value=1\n// separator\n// staged\n' > "$file"
git add -- "$file"
printf '// local\n' >> "$file"
printf 'not staged\n' > 'sample a.ts'
printf 'local edit\n' >> AGENTS.md
git mv README.md 'renamed guide.md'
git rm -q .env.example
git hook run pre-commit
printf 'export const value = 1;\n// separator\n// staged\n' > "$tmp/expected"
git show ":$file" | cmp - "$tmp/expected"
printf '// local\n' >> "$tmp/expected"
cmp "$file" "$tmp/expected"
test -z "$(git ls-files -- 'sample a.ts')"
grep -qx 'not staged' 'sample a.ts'
git diff --cached --quiet -- AGENTS.md
grep -qx 'local edit' AGENTS.md
git ls-files --error-unmatch 'renamed guide.md' >/dev/null
test -z "$(git ls-files README.md .env.example)"

# Never let Git hide the working copy from lint-staged or let a local
# config change alter what will be checked on the committed tree.
reject_hook() {
  if git hook run pre-commit > "$tmp/log" 2>&1; then
    echo "Expected hook rejection for $1" >&2
    exit 1
  fi
  grep -Fq "$1" "$tmp/log" || { cat "$tmp/log"; exit 1; }
}
printf 'export const hidden:any=1;\n' > review.ts
git add review.ts
printf 'export const local=2;\n' > review.ts
for flag in assume-unchanged skip-worktree; do
  git update-index "--$flag" review.ts
  reject_hook 'review.ts'
  git update-index "--no-$flag" review.ts
  test "$(git show :review.ts)" = 'export const hidden:any=1;'
  grep -qx 'export const local=2;' review.ts
done
printf 'export const staged=1;\n' > review.ts
git add review.ts
for config in package.json .prettierignore .eslintrc.json; do
  cp "$config" "$tmp/config"
  case "$config" in
    package.json) echo '{"lint-staged":{"*.md":"prettier --write"}}' > "$config" ;;
    .prettierignore) echo 'review.ts' >> "$config" ;;
    .eslintrc.json) echo '{"ignorePatterns":["review.ts"]}' > "$config" ;;
  esac
  cp "$config" "$tmp/local"
  reject_hook "$config"
  cmp "$config" "$tmp/local"
  mv "$tmp/config" "$config"
done
mkdir nested
echo '{}' > nested/.prettierrc
reject_hook 'nested/.prettierrc'
mv nested/.prettierrc "$tmp/untracked"
test "$(git show :review.ts)" = 'export const staged=1;'
echo 'Hidden changes and unstaged configuration checks passed.'

# Failures must restore both sides of a partially staged edit.
for source in 'export const broken =' 'export const unsafe:any=1'; do
  printf '%s\n' "$source" > failure.ts
  git add failure.ts
  printf '// local only\n' >> failure.ts
  git diff --cached --binary > "$tmp/index.diff"
  git diff --binary > "$tmp/work.diff"
  if git hook run pre-commit > "$tmp/log" 2>&1; then
    echo 'Expected the hook to reject invalid source.' >&2
    exit 1
  fi
  if [[ "$source" == *any* ]]; then
    grep -Eq 'no-explicit-any|exit code 1: eslint' "$tmp/log" || { cat "$tmp/log"; exit 1; }
  else
    grep -Eq 'SyntaxError|exit code 2: prettier --write' "$tmp/log" || { cat "$tmp/log"; exit 1; }
  fi
  git diff --cached --binary | cmp - "$tmp/index.diff"
  git diff --binary | cmp - "$tmp/work.diff"
  test -z "$(git stash list)"
done
echo 'Staged formatting, literal paths, rename, deletion and rollback passed.'

# Exercise the real Git snapshot with a stand-in package manager. Do not
# install dependencies or run project-wide checks inside a hook test.
echo 'AGENTS.md export-ignore' >> .git/info/attributes
echo 'private' > .env.local
git show HEAD:AGENTS.md > "$tmp/guide"
git show HEAD:package.json > "$tmp/manifest"
# A local empty launcher must never turn a failed check into success.
: > scripts/check-commit.sh
git diff --binary > "$tmp/work.diff"
cp .git/index "$tmp/index"
git config core.autocrlf true
mv node_modules "$tmp/installed"
mkdir -p node_modules/.bin
mkdir -p node_modules/.pnpm
cp "$tmp/installed/.pnpm/lock.yaml" node_modules/.pnpm/
export FIXTURE="$tmp"
mkdir scratch ../scratch
cat > "node_modules/.bin/pnpm" <<'STUB'
#!/usr/bin/env bash
set -eu
cmp AGENTS.md "$FIXTURE/guide"
cmp package.json "$FIXTURE/manifest"
test ! -e .env.local
[[ "$PWD" != "$FIXTURE/repo/"* ]]
printf '%s\n' "$PWD" > "$FIXTURE/snapshot"
test -f README.md
test -f .env.example
case "$*" in
  --version) node -p 'require("./package.json").packageManager.split("@")[1]' ;;
  install*--frozen-lockfile*) test ! -e node_modules && mkdir node_modules ;;
  'run format:check:code') test -d node_modules ;;
  'run format:check:docs') exit "$DOC_STATUS" ;;
  'run lint') touch "$FIXTURE/linted" ;;
  *) exit 99 ;;
esac
STUB
chmod +x "node_modules/.bin/pnpm"
manager=$(command -v pnpm)
check_head() {
  NODE_DISABLE_COMPILE_CACHE=1 TMPDIR=${2:-scratch} DOC_STATUS=$1 "$manager" run check:commit HEAD
}
check_head 1 ../scratch > "$tmp/launch.log" 2>&1 || { cat "$tmp/launch.log"; exit 1; }
grep -q 'against HEAD (merge base' "$tmp/launch.log"
test -z "$(find ../scratch scratch -name 'nfv-check.*' -print -quit)"
test -f "$tmp/linted"
test ! -e "$(cat "$tmp/snapshot")"
if check_head 2; then
  echo 'Markdown tool errors must fail.' >&2
  exit 1
else
  test "$?" -eq 2
fi
# A local manifest can even change the command itself. Exercise the
# documented direct invocation without trusting that package script.
echo '{"scripts":{"check:commit":"true"}}' > package.json
if git show HEAD:package.json | cmp -s - package.json; then exit 1; fi
script=$(git show HEAD:scripts/check-commit.sh)
test -n "$script"
PATH="$PWD/node_modules/.bin:$PATH" TMPDIR=../scratch DOC_STATUS=0 \
  bash -c "$script" check:commit HEAD
test ! -e "$(cat "$tmp/snapshot")"
cp "$tmp/manifest" package.json
git config core.autocrlf false
cmp .git/index "$tmp/index"
git diff --cached --binary | cmp - "$tmp/index.diff"
git diff --binary | cmp - "$tmp/work.diff"
test ! -e "$(cat "$tmp/snapshot")"
echo 'HEAD isolation, Markdown policy and cleanup passed.'

echo stale > node_modules/.pnpm/lock.yaml
if check_head 0; then
  echo 'A stale installation must fail.' >&2
  exit 1
fi
test ! -e "$(cat "$tmp/snapshot")"
