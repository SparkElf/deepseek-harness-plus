#!/usr/bin/env bash
#
# Build a fresh host 3080 Plus release directory on an explicit official base tag.
#
# Usage:
#   build-personal-release.sh --release <dir> [options]
#
# Options:
#   --release <dir>        Target directory under $DSH_HOME/releases/plus/ (required)
#   --repo <dir>           Plus repo checkout (default: /root/projects/deepseek-harness-plus)
#   --edition <name>       Edition id: personal | team | intranet-team (default: personal)
#   --tag <git-tag>        Official tag to build upon (default: dsh-v<dshPlus.runtime.version>)
#   --base <sha>           Expected commit SHA for --tag (default: dshPlus.sourceBase.revision)
#   --dist-source <src>    "registry" (default) or path to local packages/bundle/plus dir
#   --layer-source <dir>   Source profile carrying cordis.patch.yml (default: $DSH_HOME/profiles/plus)
#   --allow-unmerged       Skip verifying --repo HEAD is clean and aligned with origin/master
#   --rebuild-cli          Force rebuild of $REPO/packages/bundle/plus before building
#   --dry-run              Validate arguments and print resolved plan without modifying disk
set -euo pipefail

export PATH="/root/.nvm/versions/node/v24.22.3/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export HOME="${HOME:-/root}"
export DSH_HOME="${DSH_HOME:-/root/.dsh}"

NODE=/root/.nvm/versions/node/v24.22.3/bin/node
NPM_BIN=/root/.nvm/versions/node/v24.22.3/bin/npm

export DSH_PLUS_REGISTRY="${DSH_PLUS_REGISTRY:-https://registry.npmmirror.com}"
export npm_config_registry="$DSH_PLUS_REGISTRY"
# pnpm 11+ ignores npm_config_registry and reads PNPM_CONFIG_REGISTRY instead; pnpm 10
# reads npm_config_registry and ignores PNPM_CONFIG_REGISTRY. Export both spellings so
# DSH_PLUS_REGISTRY reaches the pinned pnpm of either generation.
export PNPM_CONFIG_REGISTRY="$DSH_PLUS_REGISTRY"
export DSH_PLUS_INSTALL_REGISTRY="${DSH_PLUS_INSTALL_REGISTRY:-$DSH_PLUS_REGISTRY}"

REPO=/root/projects/deepseek-harness-plus
EDITION=personal
TAG=""
BASE=""
M=""
LAYER_SOURCE="$DSH_HOME/profiles/plus"
DIST_SOURCE="registry"
ALLOW_UNMERGED=0
REBUILD_CLI=0
DRY_RUN=0

usage() { sed -n '2,18p' "$0"; exit "${1:-0}"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --release) M="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --edition) EDITION="$2"; shift 2 ;;
    --tag) TAG="$2"; shift 2 ;;
    --base) BASE="$2"; shift 2 ;;
    --dist-source) DIST_SOURCE="$2"; shift 2 ;;
    --layer-source) LAYER_SOURCE="$2"; shift 2 ;;
    --allow-unmerged) ALLOW_UNMERGED=1; shift ;;
    --rebuild-cli) REBUILD_CLI=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage 0 ;;
    *) echo "unknown option: $1" >&2; usage 2 ;;
  esac
done

[ -n "$M" ] || { echo "refusing: --release <dir> is required" >&2; usage 2; }
case "$M" in
  "$DSH_HOME/releases/plus/"?*) ;;
  *) echo "refusing: --release must live under $DSH_HOME/releases/plus/ (got $M)" >&2; exit 2 ;;
esac

[ -d "$REPO/packages/bundle/plus" ] || { echo "refusing: --repo $REPO lacks packages/bundle/plus" >&2; exit 2; }

if [ -z "$TAG" ]; then
  TAG="dsh-v$("$NODE" -p "require('$REPO/packages/bundle/plus/package.json').dshPlus.runtime.version")"
fi
if [ -z "$BASE" ]; then
  BASE="$("$NODE" -p "require('$REPO/packages/bundle/plus/package.json').dshPlus.sourceBase.revision")"
fi

if [ "$ALLOW_UNMERGED" != "1" ]; then
  if [ -n "$(git -C "$REPO" status --porcelain --untracked-files=no)" ]; then
    echo "refusing: $REPO has uncommitted tracked changes (pass --allow-unmerged to override)" >&2
    exit 3
  fi
  ORIGIN_MASTER="$(git -C "$REPO" rev-parse origin/master 2>/dev/null || true)"
  HEAD_SHA="$(git -C "$REPO" rev-parse HEAD 2>/dev/null || true)"
  if [ -n "$ORIGIN_MASTER" ] && [ "$HEAD_SHA" != "$ORIGIN_MASTER" ]; then
    echo "refusing: $REPO HEAD ($HEAD_SHA) != origin/master ($ORIGIN_MASTER); pass --allow-unmerged to override" >&2
    exit 3
  fi
fi

if [ -f "$DSH_HOME/supervisor/runtime.json" ]; then
  RUNNING=$("$NODE" -p "try{JSON.parse(require('node:fs').readFileSync('$DSH_HOME/supervisor/runtime.json','utf8')).runtime?.cwd??''}catch{''}" 2>/dev/null || true)
  if [ -n "$RUNNING" ] && [ "$RUNNING" = "$M" ]; then
    echo "refusing: the supervisor is serving $M; stop or pick another target" >&2
    exit 3
  fi
fi
SERVED_LINK="$(readlink -f "$DSH_HOME/profiles/plus" 2>/dev/null || true)"
case "$SERVED_LINK" in
  "$M"|"$M"/*)
    echo "refusing: $DSH_HOME/profiles/plus points inside $M" >&2
    exit 3
    ;;
esac

if [ "$DRY_RUN" = "1" ]; then
  echo "build-personal-release plan:"
  echo "  release:     $M"
  echo "  repo:        $REPO"
  echo "  edition:     $EDITION"
  echo "  tag/base:    $TAG ($BASE)"
  echo "  distSource:  $DIST_SOURCE"
  echo "  layerSource: $LAYER_SOURCE"
  echo "  registry:    $DSH_PLUS_REGISTRY"
  exit 0
fi

# Ensure $REPO/packages/bundle/plus/lib/bin.js exists and is not older than src/*.ts
CLI_BIN="$REPO/packages/bundle/plus/lib/bin.js"
if [ "$REBUILD_CLI" = "1" ] || [ ! -f "$CLI_BIN" ] || [ -n "$(find "$REPO/packages/bundle/plus/src" -newer "$CLI_BIN" 2>/dev/null)" ]; then
  echo "== building packages/bundle/plus CLI in $REPO =="
  if [ -x "$DSH_HOME/serial-heavy.sh" ]; then
    ( cd "$REPO" && "$DSH_HOME/serial-heavy.sh" pnpm exec tsc-compat -b packages/bundle/plus && ( cd packages/bundle/plus && pnpm exec tsdown --config-loader native ) )
  else
    ( cd "$REPO" && pnpm exec tsc-compat -b packages/bundle/plus && ( cd packages/bundle/plus && pnpm exec tsdown --config-loader native ) )
  fi
fi

NAME="$(basename "$M")"
LOG="$DSH_HOME/logs/plus-build-${NAME}.log"
mkdir -p "$DSH_HOME/logs"
exec >>"$LOG" 2>&1
echo "== $(date -Is) start target=$M edition=$EDITION tag=$TAG base=$BASE dist=$DIST_SOURCE =="

rm -rf "$M"
git clone --depth 1 --branch "$TAG" "file://$REPO" "$M"
ACTUAL_HEAD="$(git -C "$M" rev-parse HEAD)"
echo "HEAD=$ACTUAL_HEAD"
[ "$ACTUAL_HEAD" = "$BASE" ] || { echo "tag $TAG resolved to $ACTUAL_HEAD, expected $BASE"; exit 4; }

echo "== create skeleton profile =="
DSH_HOME="$M" "$NODE" "$CLI_BIN" install --edition "$EDITION" --dry-run

P="$M/profiles/plus"
echo "== rewrite workspace redirects to official base versions =="
"$NODE" - "$P" "$M" <<'NODE'
const fs = require('node:fs')
const p = process.argv[2]
const mirror = process.argv[3]
const q = String.fromCharCode(34)
const nl = String.fromCharCode(10)
// The official base version the republished aliases were cut against. A republish alias may
// carry a -sparkelf.N generation version that differs from the official base; the initial
// install resolves official packages, so strip aliases to the official base version (the
// overrides redirect to the republished alias at its own generation version).
const officialVersion = JSON.parse(fs.readFileSync(mirror + '/packages/bundle/web-app/package.json', 'utf8')).version
const wpath = p + '/pnpm-workspace.yaml'
const lines = fs.readFileSync(wpath, 'utf8').split(nl)
const kept = lines.filter((line) => {
  const t = line.trim()
  return !(t.startsWith(q + '@deepseek-ai/') && t.includes(q + ': npm:@sparkelf/'))
})
fs.writeFileSync(wpath, kept.join(nl))
const mpath = p + '/package.json'
const m = JSON.parse(fs.readFileSync(mpath, 'utf8'))
let n = 0
for (const [name, spec] of Object.entries(m.dependencies || {})) {
  if (!name.startsWith('@deepseek-ai/')) continue
  const s = String(spec)
  if (!s.startsWith('npm:@sparkelf/')) continue
  m.dependencies[name] = officialVersion
  n += 1
}
fs.writeFileSync(mpath, JSON.stringify(m, null, 2) + nl)
console.log('rewrote ' + String(n) + ' dependency aliases to official ' + officialVersion + '; stripped ' + String(lines.length - kept.length) + ' workspace redirects')
NODE

if [ "$DIST_SOURCE" != "registry" ]; then
  PUBLISHED="$("$NPM_BIN" view @sparkelf/dsh-plus version --registry "$DSH_PLUS_REGISTRY" 2>/dev/null || true)"
  [ -n "$PUBLISHED" ] || { echo "could not read published @sparkelf/dsh-plus version" >&2; exit 7; }
  "$NODE" - "$P" "$PUBLISHED" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')
const [profile, version] = process.argv.slice(2)
const mpath = path.join(profile, 'package.json')
const manifest = JSON.parse(fs.readFileSync(mpath, 'utf8'))
manifest.dependencies['@sparkelf/dsh-plus'] = version
fs.writeFileSync(mpath, JSON.stringify(manifest, null, 2) + '\n')
console.log('temporarily pinned published @sparkelf/dsh-plus ' + version + ' for initial install')
NODE
fi

echo "== install profile dependencies =="
( cd "$P" && pnpm install --no-frozen-lockfile < /dev/null )

DIST_MANIFEST_DIR="$P/node_modules/@sparkelf/dsh-plus"
if [ "$DIST_SOURCE" != "registry" ]; then
  echo "== swap in local @sparkelf/dsh-plus from $DIST_SOURCE =="
  [ -f "$DIST_SOURCE/lib/bin.js" ] || { echo "missing built distribution at $DIST_SOURCE" >&2; exit 6; }
  DIST_VERSION="$("$NODE" -p "require('$DIST_SOURCE/package.json').version")"
  rm -rf "$DIST_MANIFEST_DIR"
  cp -a "$DIST_SOURCE" "$DIST_MANIFEST_DIR"
  "$NODE" - "$P" "$DIST_VERSION" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')
const [profile, version] = process.argv.slice(2)
const mpath = path.join(profile, 'package.json')
const manifest = JSON.parse(fs.readFileSync(mpath, 'utf8'))
manifest.dependencies['@sparkelf/dsh-plus'] = version
fs.writeFileSync(mpath, JSON.stringify(manifest, null, 2) + '\n')
console.log('pinned local @sparkelf/dsh-plus ' + version)
NODE
fi

echo "== project edition offline via dsh-plus manifest =="
EDSRC_DIR="$(mktemp -d)"
"$NODE" "$CLI_BIN" manifest --distribution "$DIST_MANIFEST_DIR" --edition "$EDITION" --out "$EDSRC_DIR" >/dev/null
cp "$EDSRC_DIR/compatibility.json" "$P/compatibility.json"
"$NODE" - "$P" "$EDSRC_DIR" "$M" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')
const [profile, edDir, mirror] = process.argv.slice(2)
const officialVersion = JSON.parse(fs.readFileSync(mirror + '/packages/bundle/web-app/package.json', 'utf8')).version
const targetPath = path.join(profile, 'package.json')
const target = JSON.parse(fs.readFileSync(targetPath, 'utf8'))
const edition = JSON.parse(fs.readFileSync(path.join(edDir, 'package.json'), 'utf8'))
const deps = { ...edition.dependencies }
let stripped = 0
for (const [name, spec] of Object.entries(deps)) {
  if (!name.startsWith('@deepseek-ai/')) continue
  const s = String(spec)
  if (!s.startsWith('npm:@sparkelf/')) continue
  deps[name] = officialVersion
  stripped += 1
}
deps['@sparkelf/dsh-plus'] = target.dependencies['@sparkelf/dsh-plus']
target.dependencies = deps
target.dsh.profile.bundles = edition.dsh.profile.bundles
fs.writeFileSync(targetPath, JSON.stringify(target, null, 2) + '\n')
console.log('applied offline edition manifest: ' + String(edition.dsh.profile.bundles.length) + ' bundle(s); stripped ' + String(stripped) + ' workspace redirect(s) to official ' + officialVersion)
NODE
rm -rf "$EDSRC_DIR"

echo "== dsh-plus apply =="
( cd "$P" && "$NODE" "$CLI_BIN" apply --dsh-root "$M" )

echo "== write cordis.yml and copy user layer =="
"$NODE" - "$P" "$LAYER_SOURCE" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')
const [profile, source] = process.argv.slice(2)
fs.writeFileSync(path.join(profile, 'cordis.yml'), [
  '# dsh profile root — an empty entry list. The tree is composed as patches:',
  "# each bundle in package.json's dsh.profile.bundles, then cordis.patch.yml, then any",
  '# --patch overlays. Edit cordis.patch.yml, not this file.',
  '[]',
  '',
].join('\n'))
const layerPath = path.join(source, 'cordis.patch.yml')
if (!fs.existsSync(layerPath)) {
  console.error('missing source profile user layer at ' + layerPath)
  process.exit(5)
}
fs.copyFileSync(layerPath, path.join(profile, 'cordis.patch.yml'))
console.log('profile root written; user layer copied from ' + layerPath)
NODE

echo "== dsh-plus-build =="
"$DSH_HOME/dsh-plus-build" "$M"

echo "== check target and deploy pins =="
"$NODE" "$DSH_HOME/supervisor/check-target.mjs" --mirror "$M"
"$NODE" "$DSH_HOME/check-deploy-pins.mjs" --profile "$P"

echo "== $(date -Is) done =="
