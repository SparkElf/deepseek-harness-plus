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
#   --tag <git-tag>        Official tag to build upon (default: upstream lock tag or dsh-v<runtime.version> if it matches --base)
#   --base <sha>           Expected commit SHA for --tag (default: dshPlus.sourceBase.revision)
#   --dist-source <src>    "registry" (default) or path to local packages/bundle/plus dir
#   --layer-source <dir>   Source profile carrying cordis.patch.yml (default: $DSH_HOME/profiles/plus)
#   --allow-unmerged       Skip verifying --repo HEAD is clean and aligned with origin/master
#   --rebuild-cli          Force rebuild of $REPO/packages/bundle/plus before building
#   --dry-run              Validate arguments and print resolved plan without modifying disk
#
# Note (provenance): absorbed verbatim from the host hotfix at /root/.dsh/build-personal-release.sh
# (2026-12-13 21:24). Two host-ahead behaviors are kept: --tag defaults to the downstream
# upstream.lock tag when it resolves to --base (else dsh-v<runtime.version> only if it matches, else
# a bare commit fetch), and the build runs `dsh-plus apply --edition` (source patches, single
# install, build:official, profile install, official symlinks) then `dsh-plus-build --post-apply`
# to reuse those artifacts instead of a duplicate install/build. The repo is the authority;
# install-deploy-tools.sh syncs it to the host.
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

if [ -z "$BASE" ]; then
  BASE="$("$NODE" -p "require('$REPO/packages/bundle/plus/package.json').dshPlus.sourceBase.revision")"
fi
if [ -z "$TAG" ]; then
  LOCK_TAG="$("$NODE" -p "try{require('$REPO/downstream/upstream.lock.json').tag??''}catch{''}" 2>/dev/null || true)"
  if [ -n "$LOCK_TAG" ] && [ "$(git -C "$REPO" rev-parse --verify "${LOCK_TAG}^{commit}" 2>/dev/null || true)" = "$BASE" ]; then
    TAG="$LOCK_TAG"
  else
    RUNTIME_TAG="dsh-v$("$NODE" -p "require('$REPO/packages/bundle/plus/package.json').dshPlus.runtime.version")"
    if [ "$(git -C "$REPO" rev-parse --verify "${RUNTIME_TAG}^{commit}" 2>/dev/null || true)" = "$BASE" ]; then
      TAG="$RUNTIME_TAG"
    fi
  fi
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
  echo "  tag/base:    ${TAG:-<commit>} ($BASE)"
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
echo "== $(date -Is) start target=$M edition=$EDITION tag=${TAG:-<commit>} base=$BASE dist=$DIST_SOURCE =="

rm -rf "$M"
if [ -n "$TAG" ] && { git -C "$REPO" show-ref --verify --quiet "refs/tags/$TAG" || git -C "$REPO" show-ref --verify --quiet "refs/heads/$TAG"; }; then
  git clone --depth 1 --branch "$TAG" "file://$REPO" "$M"
else
  git init -q "$M"
  TARGET_REV="$BASE"
  [ -n "$TAG" ] && TARGET_REV="$TAG"
  git -C "$M" remote add origin "file://$REPO"
  git -C "$M" fetch --depth 1 --upload-pack="git -c uploadpack.allowAnySHA1InWant=true upload-pack" origin "$TARGET_REV"
  git -C "$M" checkout -q FETCH_HEAD
fi
ACTUAL_HEAD="$(git -C "$M" rev-parse HEAD)"
echo "HEAD=$ACTUAL_HEAD"
[ "$ACTUAL_HEAD" = "$BASE" ] || { echo "tag ${TAG:-<commit>} resolved to $ACTUAL_HEAD, expected $BASE"; exit 4; }

echo "== create minimal skeleton profile =="
# --dsh-root seeds the skeleton pnpmfile with the official roster, so the shipped-lockfile
# fetch inside apply sees the same pnpmfile bytes the lockfile was generated with.
DSH_HOME="$M" "$NODE" "$CLI_BIN" install --edition "$EDITION" --dry-run --dsh-root "$M"

P="$M/profiles/plus"
DIST_MANIFEST_DIR="$P/node_modules/@sparkelf/dsh-plus"
if [ "$DIST_SOURCE" != "registry" ]; then
  echo "== stage local @sparkelf/dsh-plus tarball from $DIST_SOURCE =="
  [ -f "$DIST_SOURCE/lib/bin.js" ] || { echo "missing built distribution at $DIST_SOURCE" >&2; exit 6; }
  [ -f "$REPO/scripts/release/publish-plus.mjs" ] || { echo "missing workspace rewrite helper at $REPO/scripts/release/publish-plus.mjs" >&2; exit 6; }
  STAGE_DIR="$M/.dist-plus-stage"
  rm -rf "$STAGE_DIR" "$M/.dist-plus.tgz"
  mkdir -p "$STAGE_DIR"
  cp -a "$DIST_SOURCE/package.json" "$DIST_SOURCE/cordis.patch.yml" "$DIST_SOURCE/lib" "$STAGE_DIR/"
  for extra in README.md README.zh.md README.i18n.yaml patches; do
    [ -e "$DIST_SOURCE/$extra" ] && cp -a "$DIST_SOURCE/$extra" "$STAGE_DIR/"
  done
  REWRITE_SCRIPT="$M/.dist-plus-rewrite.mjs"
  cat >"$REWRITE_SCRIPT" <<'NODE'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const [repoDir, pkgPath] = process.argv.slice(2)
const { rewrite } = await import(pathToFileURL(path.join(repoDir, 'scripts/release/publish-plus.mjs')).href)
const manifest = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
rewrite(manifest.dependencies)
rewrite(manifest.optionalDependencies)
rewrite(manifest.peerDependencies)
delete manifest.devDependencies
fs.writeFileSync(pkgPath, JSON.stringify(manifest, null, 2) + '\n')
NODE
  "$NODE" "$REWRITE_SCRIPT" "$REPO" "$STAGE_DIR/package.json"
  rm -f "$REWRITE_SCRIPT"
  PACK_OUT="$(cd "$STAGE_DIR" && "$NPM_BIN" pack --json --pack-destination "$M")"
  PACK_FILE="$("$NODE" -e "const d=JSON.parse(process.argv[1]); process.stdout.write(d[0].filename)" "$PACK_OUT")"
  mv "$M/$PACK_FILE" "$M/.dist-plus.tgz"
  rm -rf "$STAGE_DIR"
  mkdir -p "$DIST_MANIFEST_DIR"
  rm -rf "$DIST_MANIFEST_DIR"/*
  tar -xzf "$M/.dist-plus.tgz" --strip-components=1 -C "$DIST_MANIFEST_DIR"
  "$NODE" - "$P" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')
const profile = process.argv[2]
const mpath = path.join(profile, 'package.json')
const manifest = JSON.parse(fs.readFileSync(mpath, 'utf8'))
manifest.dependencies['@sparkelf/dsh-plus'] = 'file:../../.dist-plus.tgz'
fs.writeFileSync(mpath, JSON.stringify(manifest, null, 2) + '\n')
console.log('staged local @sparkelf/dsh-plus as file:../../.dist-plus.tgz')
NODE
else
  echo "== stage published @sparkelf/dsh-plus from $DSH_PLUS_REGISTRY (single profile install in apply) =="
  DIST_VERSION="$("$NODE" -p "require('$P/package.json').dependencies['@sparkelf/dsh-plus']")"
  TMP_PACK="$(mktemp -d)"
  PACK_OUT="$(cd "$M" && "$NPM_BIN" pack "@sparkelf/dsh-plus@${DIST_VERSION}" --registry "$DSH_PLUS_REGISTRY" --json --pack-destination "$TMP_PACK")"
  PACK_FILE="$("$NODE" -e "const d=JSON.parse(process.argv[1]); process.stdout.write(d[0].filename)" "$PACK_OUT")"
  mkdir -p "$DIST_MANIFEST_DIR"
  rm -rf "$DIST_MANIFEST_DIR"/*
  tar -xzf "$TMP_PACK/$PACK_FILE" --strip-components=1 -C "$DIST_MANIFEST_DIR"
  rm -rf "$TMP_PACK"
  LOCKDIR="$DIST_MANIFEST_DIR/profile-lockfile/$EDITION"
  if [ -f "$LOCKDIR/pnpm-lock.yaml" ] && [ -f "$LOCKDIR/package.json" ]; then
    cp "$LOCKDIR/pnpm-lock.yaml" "$LOCKDIR/package.json" "$P/"
  fi
fi

echo "== dsh-plus apply (source patches, source build, profile install, official symlinks) =="
( cd "$P" && "$DSH_HOME/serial-heavy.sh" --heavy "$NODE" "$CLI_BIN" apply --dsh-root "$M" --edition "$EDITION" )

# The frozen install moves the manually staged carrier (excluded from the shipped lockfile) into
# node_modules/.ignored; restore it so the profile keeps its launcher distribution. Idempotent.
if [ -d "$P/node_modules/.ignored/@sparkelf/dsh-plus" ] && [ ! -e "$P/node_modules/@sparkelf/dsh-plus" ]; then
  mkdir -p "$P/node_modules/@sparkelf"
  mv "$P/node_modules/.ignored/@sparkelf/dsh-plus" "$P/node_modules/@sparkelf/dsh-plus"
  echo "== restored carrier @sparkelf/dsh-plus from .ignored =="
fi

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

echo "== verify release links and official client build =="
"$DSH_HOME/dsh-plus-build" --post-apply "$M"

echo "== check target and deploy pins =="
"$NODE" "$DSH_HOME/supervisor/check-target.mjs" --mirror "$M"
"$NODE" "$DSH_HOME/check-deploy-pins.mjs" --profile "$P"

echo "== $(date -Is) done =="
