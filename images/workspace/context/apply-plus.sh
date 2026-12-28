#!/bin/bash
# DataOps-specific preparation and repair around the one-shot Plus install.
#
# `dsh-plus install --edition team --dsh-root /opt/dsh-source` (run by the Dockerfile between the
# two modes) owns the profile creation, source patch set, official build, profile install and
# official package relinking. This script keeps only the DataOps-specific source edits and
# post-install repairs that the distribution does not own:
#
#   prepare  source text patches that must land before build:official
#   repair   compiled chat-bundle repair, dataops-im bundle row, slots flattening, build-only
#            cleanup, and the optional runtime prune (RUNTIME_PRUNE=1, same layer as the build so
#            deleted bytes do not survive as whiteouts in a later stage).
set -eux

source_root=/opt/dsh-source
profile_dir=/opt/dsh-home/profiles/dataops-web
mode="${1:-}"
phase_started="$(date +%s)"

usage() {
  echo "usage: apply-plus.sh prepare|repair" >&2
  exit 2
}

patch_source_inputs() {
  # `UserStyleBubble` calls the `renderSlotChain` prop directly (MessageItem.tsx:226) and declares it
  # required (line 191), but the `conversation.chat.node` host renders that entry without the prop, so
  # the user-message bubble crashed with "TypeError: renderSlotChain is not a function" and the slot
  # entry was dropped (measured 2026-11-05, aarch64 + x86). Default it to the file's own
  # NO_MESSAGE_SOURCE no-op: the seat renders empty instead of throwing.
  message_item="$source_root/packages/client/ui-chat/src/client/chat/MessageItem.tsx"
  test -f "$message_item"
  if ! grep -q 'renderSlotChain' "$message_item"; then
    # The fork moved renderSlotChain out of MessageItem (TurnTailNodeView owns it now), so the
    # UserStyleBubble crash this patch worked around cannot occur. Skip instead of failing.
    echo "MessageItem.tsx no longer uses renderSlotChain; skipping the bubble default patch"
  elif ! grep -q 'renderSlotChain = NO_MESSAGE_SOURCE' "$message_item"; then
    sed -i 's/^  node, renderSlotChain, content, loadImage, renderFactorySlot, actions,$/  node, renderSlotChain = NO_MESSAGE_SOURCE, content, loadImage, renderFactorySlot, actions,/' "$message_item"
    grep -q 'node, renderSlotChain = NO_MESSAGE_SOURCE, content' "$message_item" || {
      echo "MessageItem.tsx patch anchor moved: UserStyleBubble no longer destructures renderSlotChain on the reviewed line" >&2
      exit 1
    }
  fi
  echo "  patched UserStyleBubble: renderSlotChain defaults to NO_MESSAGE_SOURCE"

  # A bare Markdown link such as `[report.zip](report.zip)` used to resolve from the
  # session's live cwd. DataOps KB sessions run with cwd=/workspace/kb, so the link
  # silently became /workspace/kb/report.zip even when the file lived elsewhere.
  # Resolve bare links from the workspace root; only explicit `./`, `../`, rooted, or
  # drive paths keep the live-cwd base. The anchor check fails the build on upstream drift.
  file_path="$source_root/packages/client/ui-chat/src/client/file-path.ts"
  test -f "$file_path"
  node - "$file_path" <<'NODE'
const fs = require('node:fs')
const path = process.argv[2]
let text = fs.readFileSync(path, 'utf8')
if (!text.includes('__dshBareFileLinkFromWorkspaceRoot')) {
  const anchor = `    const cwd = host?.cwd ?? listedWorkingDirectory(ctx.sessions.list.getSnapshot(), sessionId)
    return resolveWorkspacePath(cwd, path)`
  if (!text.includes(anchor)) {
    console.error('ui-chat/file-path.ts anchor missing: cannot patch bare file-link resolution')
    process.exit(1)
  }
  const replacement = `    const cwd = host?.cwd ?? listedWorkingDirectory(ctx.sessions.list.getSnapshot(), sessionId)
    const snapshot = ctx.sessions.list.getSnapshot()
    const session = snapshot.byId[sessionId]
    const explicitRelative = /^(?:\\.{1,2}[\\/]|[\\/]|[a-z]:[\\/])/i.test(path)
    // __dshBareFileLinkFromWorkspaceRoot: a bare link belongs to the workspace root,
    // not to a mutable cwd (DataOps KB sessions would fold it into /workspace/kb).
    return resolveWorkspacePath(explicitRelative ? cwd : session?.cwd, path)`
  fs.writeFileSync(path, text.replace(anchor, replacement))
  text = fs.readFileSync(path, 'utf8')
}
if (!text.includes('__dshBareFileLinkFromWorkspaceRoot')) process.exit(1)
NODE
  grep -q '__dshBareFileLinkFromWorkspaceRoot' "$file_path"
  echo "  patched Chat bare file links to resolve from the workspace root"
}

ensure_dataops_im_bundle() {
  # The reviewed team edition installs @sparkelf/dsh-dataops-im as a package but does not mount it;
  # the workspace mounts its admin settings page through the bundle row. The package is already a
  # profile dependency (team.packages), so only the bundle row is added here.
  node - "$profile_dir" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')
const directory = process.argv[2]
const manifestPath = path.join(directory, 'package.json')
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
manifest.dsh = manifest.dsh && typeof manifest.dsh === 'object' ? manifest.dsh : {}
manifest.dsh.profile = manifest.dsh.profile && typeof manifest.dsh.profile === 'object' ? manifest.dsh.profile : {}
const bundles = Array.isArray(manifest.dsh.profile.bundles) ? manifest.dsh.profile.bundles : []
if (!bundles.includes('@sparkelf/dsh-dataops-im')) {
  bundles.push('@sparkelf/dsh-dataops-im')
  manifest.dsh.profile.bundles = bundles
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  console.log('  added @sparkelf/dsh-dataops-im bundle row')
}
NODE
}

patch_compiled_chat_bundle() {
  # The profile links `@deepseek-ai/dsh-client-ui-chat` from /opt/dsh-source and serves its client
  # bundle from `lib/client.js`. The source patch above only reaches the browser if the official
  # build recompiles ui-chat; in the image the prebuilt `lib/` is what ships, so a box rebuilt from
  # this script kept the old bare-link base until it was repaired by hand in
  # `lib/types/client/apply.js`. Patch the emitted modules and the bundle here as well, after
  # install, so the repair is reproducible. Every replacement is anchor-checked and idempotent: a
  # build that did recompile from the patched TS already contains the fixed calls and is left alone.
  node - "$source_root/packages/client/ui-chat" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')
const root = process.argv[2]
const bundle = path.join(root, 'lib/client.js')
const MARK = '__dshBareFileLinkFromWorkspaceRoot'
const BROKEN = /function sessionFilePath\(ctx,\s*sessionId\)\s*\{\s*return path=>resolveWorkspacePath\(sessionDirectory\(ctx\.sessions,\s*sessionId\),\s*path\)\s*\}/
const FIXED = 'function sessionFilePath(ctx,sessionId){return path=>{const s=ctx.sessions.list.getSnapshot().byId[sessionId];const explicit=/^(?:\\.{1,2}[\\\\/]|[\\\\/]|[a-z]:[\\\\/])/i.test(path);/* ' + MARK + ' */return resolveWorkspacePath(explicit?sessionDirectory(ctx.sessions,sessionId):s?.cwd,path)}}'

if (!fs.existsSync(bundle)) {
  console.error('ui-chat compiled bundle missing: ' + bundle)
  process.exit(1)
}
let text = fs.readFileSync(bundle, 'utf8')
if (!text.includes(MARK)) {
  if (!BROKEN.test(text)) {
    // 0.2.3-alpha.2 moved or rewrote the compiled helper; the source-level patch above remains
    // the authority. Treat a missing old anchor as a retired workaround, not a build failure.
    console.log('  ui-chat compiled sessionFilePath anchor retired; skipping stale bundle patch')
  } else {
    text = text.replace(BROKEN, FIXED)
    fs.writeFileSync(bundle, text)
    text = fs.readFileSync(bundle, 'utf8')
    if (!text.includes(MARK)) {
      console.error('ui-chat compiled bare-link patch did not stick')
      process.exit(1)
    }
    console.log('  patched ui-chat lib/client.js: bare links resolve from the workspace root')
  }
}
NODE
  echo "  verified ui-chat compiled bare file links"
}

flatten_slots() {
  # `@deepseek-ai/dsh-client-ui-chat` augments the slots service with the chain renderer
  # (`renderSlotChain`), and that augmentation only exists on the copy of
  # `@deepseek-ai/dsh-client-ui-slots` it imported. pnpm nested 75 copies of that package into the
  # profile (identical version, different peer contexts, even under nodeLinker: hoisted), so
  # `UserStyleBubble` in the api-gateway / agent-team client bundles received a SlotCore without
  # `renderSlotChain` and the `conversation.chat.node` slot crashed with
  # "TypeError: renderSlotChain is not a function" (measured 2026-11-05 on aarch64 and x86).
  # Flatten every nested copy onto the top-level one, the same way the sidebar fork is linked.
  slots_link="$profile_dir/node_modules/@deepseek-ai/dsh-client-ui-slots"
  test -e "$slots_link"
  slots_real=$(readlink -f "$slots_link")
  # The top-level copy may itself be a symlink into the pnpm store, so "one real directory" is not
  # the right assertion; every copy must RESOLVE to the same target instead.
  find_slots() {
    find "$profile_dir/node_modules" \
      -path "*/node_modules/@deepseek-ai/dsh-client-ui-slots" \( -type d -o -type l \) 2>/dev/null
  }
  for d in $(find_slots); do
    [ "$(readlink -f "$d")" = "$slots_real" ] && continue
    rm -rf "$d"
    ln -sfn "$slots_link" "$d"
  done
  distinct=$(for d in $(find_slots); do readlink -f "$d"; done | sort -u | wc -l)
  test "$distinct" -eq 1 || {
    echo "slots flatten left $distinct distinct targets for @deepseek-ai/dsh-client-ui-slots (expected 1)" >&2
    exit 1
  }
  echo "  slots flattened: all copies resolve to ${slots_real}"
}

cleanup_build_only() {
  # The plus layer is immutable runtime input. Prune artifacts that only served the source build
  # and are never loaded by DSH at runtime. This runs in the same BuildKit layer as the build, so
  # the deleted bytes do not remain in a lower layer as whiteouts.
  echo "  pruning build-only source maps/tests and Python caches"
  find "$source_root" -type f -name '*.map' -delete 2>/dev/null || true
  # `benchmarks/` is an official workspace package (`@deepseek-ai/dsh-benchmarks`): apply lists
  # this source tree's workspace roster to write the profile `.pnpmfile.cjs`. Prune nested
  # benchmark directories only; keep the top-level workspace manifest.
  for name in tests docs coverage; do
    find "$source_root" -type d -name "$name" -prune -exec rm -rf {} + 2>/dev/null || true
  done
  find "$source_root" -mindepth 2 -type d -name benchmarks -prune -exec rm -rf {} + 2>/dev/null || true
  find "$source_root" -type f -name '*.pyc' -delete 2>/dev/null || true
  find /usr/local/lib/python3.12/site-packages -type d -name tests -prune -exec rm -rf {} + 2>/dev/null || true
  find /usr/local/lib/python3.12/site-packages -type f -name '*.pyc' -delete 2>/dev/null || true
}

runtime_prune() {
  if [ "${RUNTIME_PRUNE:-0}" != "1" ]; then
    echo "  runtime prune disabled (RUNTIME_PRUNE != 1)"
    return 0
  fi
  echo "  runtime prune enabled: deleting only RUNTIME-PRUNE.md delete candidates"
  bash /usr/local/bin/runtime-prune.sh --root "$source_root" --apply
}

case "$mode" in
  prepare)
    printf 'registry=%s\n' "${DSH_PLUS_INSTALL_REGISTRY:-https://registry.npmjs.org}" > "$source_root/.npmrc"
    patch_source_inputs
    ;;
  repair)
    printf 'registry=%s\n' "${DSH_PLUS_INSTALL_REGISTRY:-https://registry.npmjs.org}" > "$profile_dir/.npmrc"
    test -f "$profile_dir/.dsh-plus/patchset.lock.json"
    test -f "$source_root/.dataops-official-build.json"
    ensure_dataops_im_bundle
    patch_compiled_chat_bundle
    flatten_slots
    cleanup_build_only
    runtime_prune
    ;;
  *)
    usage
    ;;
esac
echo "apply-plus mode=${mode} seconds=$(( $(date +%s) - phase_started ))"
