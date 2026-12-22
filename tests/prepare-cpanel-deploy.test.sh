#!/usr/bin/env bash

set -euo pipefail

readonly test_root="$(mktemp -d)"
trap 'rm -rf "${test_root}"' EXIT

readonly repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cp "$repo/prepare-cpanel-deploy.sh" "${test_root}/prepare-cpanel-deploy.sh"

# shellcheck source=/dev/null
source "${test_root}/prepare-cpanel-deploy.sh"

make_sharp_package() {
  local fixture_root="$1"
  local package_name="$2"

  mkdir -p "${fixture_root}/node_modules/@img/${package_name}"
  printf '{}\n' >"${fixture_root}/node_modules/@img/${package_name}/package.json"
}

assert_allowed() {
  local fixture_root="$1"

  if ! validate_sharp_platform_packages "${fixture_root}/node_modules"; then
    echo "Expected Linux x64 Sharp packages to pass validation." >&2
    exit 1
  fi
}

assert_rejected() {
  local package_name="$1"
  local fixture_root="${test_root}/${package_name}"

  make_sharp_package "${fixture_root}" "${package_name}"
  if validate_sharp_platform_packages "${fixture_root}/node_modules"; then
    echo "Expected ${package_name} to fail validation." >&2
    exit 1
  fi
}

readonly allowed_root="${test_root}/allowed"
make_sharp_package "${allowed_root}" "sharp-linux-x64"
make_sharp_package "${allowed_root}" "sharp-linuxmusl-x64"
make_sharp_package "${allowed_root}" "sharp-libvips-linux-x64"
make_sharp_package "${allowed_root}" "sharp-libvips-linuxmusl-x64"
assert_allowed "${allowed_root}"

assert_rejected "sharp-darwin-x64"
assert_rejected "sharp-win32-x64"
assert_rejected "sharp-linux-arm64"
assert_rejected "sharp-wasm32"

readonly source_without_public="${test_root}/source-without-public"
readonly deploy_without_public="${test_root}/deploy-without-public"
mkdir -p "${source_without_public}" "${deploy_without_public}"
copy_public_assets "${source_without_public}" "${deploy_without_public}"
if [[ ! -d "${deploy_without_public}/public" ]]; then
  echo "Expected an empty public directory when the clean source has no public assets." >&2
  exit 1
fi

echo "Sharp platform package validation passed."

# Copy only the real optimizer and its imports. No symlinks back to the
# workspace, where pnpm would make a missing Sharp installation invisible.
bundle="$test_root/bundle"
mkdir -p "$bundle/.next/static" "$bundle/node_modules/next"
touch "$bundle/server.js" "$bundle/.next/static/fixture.js"
echo '{}' >"$bundle/package.json"
(
  cd "$repo"
  NODE_ENV=production node - "$bundle/node_modules/next" <<'NODE'
const fs = require("node:fs");
const path = require("node:path");
const root = path.dirname(require.resolve("next/package.json"));
require("next/dist/server/image-optimizer");
for (const file of Object.keys(require.cache)) {
  if (!file.startsWith(root + path.sep)) continue;
  const target = path.join(process.argv[2], path.relative(root, file));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(file, target);
}
NODE
)

materialize_sharp "$repo" "$bundle"
assert_allowed "$bundle"
archive="$test_root/runtime.zip"
(cd "$bundle" && zip -0qr "$archive" .)
validate_archive "$archive" "$test_root/listing" "$test_root/unpacked"

# A working Sharp above the extraction directory must not rescue a broken ZIP.
mkdir "$test_root/node_modules"
ln -s "$bundle/node_modules/next/node_modules/sharp" "$test_root/node_modules/sharp"
for missing in '*/versions.json' '*.node' 'node_modules/next/node_modules/sharp/*'; do
  broken_dir="$(mktemp -d "$test_root/broken.XXXXXX")"
  cp "$archive" "$test_root/broken.zip"
  zip -qd "$test_root/broken.zip" "$missing"
  if NODE_PATH="$repo/node_modules" validate_archive \
    "$test_root/broken.zip" "$test_root/listing" "$broken_dir/unpacked" \
    >"$test_root/error" 2>&1; then
    echo "Expected archive missing $missing to fail." >&2
    exit 1
  fi
  grep -q 'Sharp runtime check failed' "$test_root/error" || { cat "$test_root/error"; exit 1; }
done
echo "Sharp optimizer ZIP regression checks passed."
