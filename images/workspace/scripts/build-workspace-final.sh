#!/usr/bin/env bash
# Build the DataOps AI workspace image in three layers: base -> plus -> runtime.
#
# This is the monorepo copy of `dataops/infra/docker-workspace/build-workspace-final.sh`. The
# build semantics are unchanged: the layers are chained by image ID (never by a surviving
# intermediate tag), the build runs with `--network host`, and the final image is tagged
# `<repo>:final-<stamp>`, `<repo>:final` and `<repo>:local`.
#
# Two inputs are not part of this repository and are named rather than guessed:
#   WORKSPACE_GATEWAY_PROTOCOL_CONTEXT  DataOps-owned `packages/workspace-web-gateway-protocol`
#   context artifacts                   dsh-src.tar.gz, the Plus tarball, vendor/*.tgz
# `scripts/prepare-inputs.sh` materializes the artifacts from a DataOps checkout or from public
# sources and verifies them; `--print` resolves every command and reports missing inputs without
# building anything.
#
# A candidate repository (`*candidate*`) also writes acceptance/release-binding.json after the
# build and fails when the binding cannot be verified. Production repositories skip that step, so
# a production build cannot replace the candidate record. Set RELEASE_BINDING=off to opt out.
#
# Usage:
#   ./build-workspace-final.sh 0.2.9-alpha.105
#   ./build-workspace-final.sh 0.2.9-alpha.105 --print
#   IMAGE_REPOSITORY=dataops-ai-workspace-candidate ./build-workspace-final.sh 0.2.9-alpha.106
#   DSH_PLUS_TARBALL=/tmp/rel/sparkelf-dsh-plus-0.2.9-alpha.105.tgz ./build-workspace-final.sh 0.2.9-alpha.105
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ctx="$here/context"
repo_root="$(cd "$here/../.." && pwd)"

print_only=0
args=()
for arg in "$@"; do
  case "$arg" in
    --print) print_only=1 ;;
    -*) echo "unknown option: $arg" >&2; exit 2 ;;
    *) args+=("$arg") ;;
  esac
done
version="${args[0]:?usage: $0 <plus-version> [--print]}"

image_repo="${IMAGE_REPOSITORY:-dataops-ai-workspace}"
profile_defaults="${DATAOPS_PROFILE_DEFAULTS:-cordis.patch.yml}"
stamp="$(date +%Y%m%d-%H%M)"
plus_version="${DSH_PLUS_VERSION:-$version}"
# The image builds from the monorepo source base. Read the pin dynamically from the distribution
# manifest so a sourceBase advance moves the build default with it; upstream.lock.json is the
# committed record and must agree (the downstream governance gate enforces the same equality).
source_base_revision="$(node -p "require(process.argv[1]).dshPlus?.sourceBase?.revision || ''" "$repo_root/packages/bundle/plus/package.json" 2>/dev/null || true)"
lock_source_revision="$(node -p "require(process.argv[1]).revision || ''" "$repo_root/downstream/upstream.lock.json" 2>/dev/null || true)"
if [ -n "$source_base_revision" ] && [ -n "$lock_source_revision" ] && [ "$source_base_revision" != "$lock_source_revision" ]; then
  echo "error: dshPlus.sourceBase ($source_base_revision) != downstream/upstream.lock.json ($lock_source_revision); align the lock before building" >&2
  exit 3
fi
pinned_source_revision="${source_base_revision:-$lock_source_revision}"
source_revision="${DSH_SOURCE_REVISION:-$pinned_source_revision}"
source_registry="${DSH_SOURCE_REGISTRY:-https://registry.npmjs.org}"
plus_registry="${DSH_PLUS_INSTALL_REGISTRY:-https://registry.npmjs.org}"

tarball="${DSH_PLUS_TARBALL:-$ctx/sparkelf-dsh-plus-${plus_version}.tgz}"
dest="$ctx/sparkelf-dsh-plus-${plus_version}.tgz"

gateway_context="${WORKSPACE_GATEWAY_PROTOCOL_CONTEXT:-$ctx/workspace-web-gateway-protocol}"
release_binding="$here/acceptance/release-binding.json"
release_binding_mode="${RELEASE_BINDING:-auto}"

# The binding names the source revision and Plus version a candidate was built from. Neither may
# be empty: an empty revision is exactly the defect G9 recorded on the production image. A caller
# that overrides the revision away from upstream.lock would produce an image the committed binding
# cannot describe, so that mismatch fails before the build instead of being recorded as fact.
assert_nonempty() {
  if [ -z "$2" ]; then
    echo "error: $1 is empty; set it explicitly or fix the pinned lock" >&2
    exit 3
  fi
}
assert_nonempty "Plus version" "$plus_version"
assert_nonempty "DSH source revision" "$source_revision"
if [[ ! "$source_revision" =~ ^[0-9a-f]{40}$ ]]; then
  echo "error: DSH source revision is not a 40-hex commit: $source_revision" >&2
  exit 3
fi
case "$image_repo" in
  *candidate*) candidate_repository=1 ;;
  *) candidate_repository=0 ;;
esac
if [ -n "$pinned_source_revision" ] && [ "$source_revision" != "$pinned_source_revision" ]; then
  if [ "$candidate_repository" = "1" ]; then
    echo "error: DSH_SOURCE_REVISION=$source_revision differs from downstream/upstream.lock.json=$pinned_source_revision" >&2
    echo "       A candidate binding records the lock revision; update the lock or build the pinned revision." >&2
    exit 3
  fi
  echo "warning: building $source_revision, but downstream/upstream.lock.json pins $pinned_source_revision" >&2
fi
if [ "$release_binding_mode" != "auto" ] && [ "$release_binding_mode" != "off" ]; then
  echo "error: RELEASE_BINDING must be auto or off, got: $release_binding_mode" >&2
  exit 2
fi

# Inputs a build needs but this repository deliberately does not carry. `prepare-inputs.sh`
# supplies and verifies them; this list reports every absence at once so a reviewer sees the
# whole surface before a build starts.
missing=()
test -f "$tarball" || missing+=("plus tarball: $tarball (run scripts/prepare-inputs.sh)")
test -f "$ctx/dsh-src.tar.gz" || missing+=("DSH source tarball: $ctx/dsh-src.tar.gz (run scripts/prepare-inputs.sh)")
if [ ! -f "$gateway_context/index.js" ]; then
  missing+=("gateway protocol context has no index.js: $gateway_context")
fi
# `COPY vendor/` carries these tarballs into the image; a missing file fails the Plus or
# Runtime layer after a long install, so resolve them here too. dataops-im/group-chat left
# this list when their pins became registry specifiers (plugins#77); the vendored form is
# reserved for packages the registry does not serve yet.
for vendor_tarball in \
  xlsx-0.20.3.tgz \
  sparkelf-dsh-better-sidebar-0.33.0-sparkelf.2.tgz \
  sparkelf-dsh-dataops-managed-0.4.11.tgz; do
  test -f "$ctx/vendor/$vendor_tarball" || missing+=("vendor tarball: $ctx/vendor/$vendor_tarball (run scripts/prepare-inputs.sh)")
done

# The native engines (knowledge-base librelate_ffi) require GLIBC >= 2.39, so trixie (2.41) is
# the default OS base. bookworm (2.36) stays available only as an explicit DEBIAN_SUITE override
# for legacy rollback; its tag is kept separate so SKIP_BASE and rollback never confuse the two.
debian_suite="${DEBIAN_SUITE:-trixie}"
if [ "$debian_suite" = "bookworm" ]; then
  base_ref="$image_repo:base-py312"
else
  base_ref="$image_repo:base-py312-$debian_suite"
fi
plus_ref="$image_repo:plus-cli-py312-${plus_version}"
runtime_files_ref="$image_repo:runtime-files"

# The named context is only meaningful once it resolves; omitting it keeps a printed plan
# copy-pasteable instead of carrying an empty `--build-context name=`.
gateway_context_args=()
if [ -n "$gateway_context" ]; then
  gateway_context_args=(--build-context "workspace-web-gateway-protocol=$gateway_context")
fi

base_image_args=()
if [ -n "${NODE_BASE_IMAGE:-}" ]; then
  base_image_args+=(--build-arg "NODE_BASE_IMAGE=$NODE_BASE_IMAGE")
fi
if [ -n "${PYTHON_BASE_IMAGE:-}" ]; then
  base_image_args+=(--build-arg "PYTHON_BASE_IMAGE=$PYTHON_BASE_IMAGE")
fi
if [ -n "${DEBIAN_SUITE:-}" ]; then
  base_image_args+=(--build-arg "DEBIAN_SUITE=$DEBIAN_SUITE")
fi

build_base=(docker build --network host -f "$ctx/Dockerfile" --target workspace-base
  "${gateway_context_args[@]}" "${base_image_args[@]}" -q "$ctx")
plus_tar="$(mktemp -d)/plus-cli.tar"
build_plus=(docker build --network host -f "$ctx/Dockerfile.plus-cli-src"
  "${gateway_context_args[@]}"
  --build-arg "BASE_IMAGE=$base_ref"
  --build-arg "DSH_PLUS_VERSION=${plus_version}"
  --build-arg "DSH_SOURCE_REVISION=${source_revision}"
  --build-arg "DSH_SOURCE_REGISTRY=${source_registry}"
  --build-arg "DATAOPS_PROFILE_DEFAULTS=${profile_defaults}"
  --build-arg "DSH_PLUS_INSTALL_REGISTRY=${plus_registry}"
  --build-arg "HTTP_PROXY=${HTTP_PROXY:-}" --build-arg "HTTPS_PROXY=${HTTPS_PROXY:-}"
  --build-arg "NO_PROXY=${NO_PROXY:-localhost,127.0.0.1,registry.npmmirror.com}"
  --output type=docker,dest="$plus_tar" "$ctx")
runtime_tar="$(mktemp -d)/runtime-cli.tar"
build_runtime=(docker build --network host -f "$ctx/Dockerfile.runtime-cli"
  --build-arg "DSH_LAYER_IMAGE=$plus_ref"
  # The Dockerfile defaults this to the production repository. Passing the tag this build just
  # created keeps a candidate runtime layer from copying the production runtime-files image.
  --build-arg "DATAOPS_RUNTIME_FILES_IMAGE=$runtime_files_ref"
  --build-arg "DSH_PLUS_VERSION=${plus_version}"
  --build-arg "DATAOPS_PROFILE_DEFAULTS=${profile_defaults}" --no-cache --progress=plain --output type=docker,dest="$runtime_tar" "$ctx")

if [ "$print_only" = "1" ]; then
  echo "==> plan (no build)"
  echo "  plus version : $plus_version"
  echo "  source rev   : $source_revision"
  echo "  context      : $ctx"
  echo "  tags         : $image_repo:final-$stamp, :final, :local"
  if [ "$candidate_repository" = "1" ] && [ "$release_binding_mode" = "auto" ]; then
    echo "  binding      : $release_binding (written and verified after the build)"
  else
    echo "  binding      : skipped (repository is not a candidate namespace or RELEASE_BINDING=off)"
  fi
  echo
  print_cmd() {
    local a
    for a in "$@"; do
      if [ -z "$a" ] || [[ "$a" == *[[:space:]]* ]]; then printf "'%s' " "$a"; else printf '%s ' "$a"; fi
    done
    echo
  }
  for step in base plus runtime; do
    var="build_$step[@]"
    echo "==> $step"
    printf '  '
    print_cmd "${!var}"
  done
  echo
  if [ "${#missing[@]}" -gt 0 ]; then
    echo "==> missing inputs (${#missing[@]})"
    printf '  - %s\n' "${missing[@]}"
    echo
    echo "A build would fail before producing an image. See docs/workspace-image-migration-gap.md."
  else
    echo "==> all declared inputs present"
  fi
  exit 0
fi

if [ "${#missing[@]}" -gt 0 ]; then
  echo "cannot build: ${#missing[@]} required input(s) missing" >&2
  printf '  - %s\n' "${missing[@]}" >&2
  echo "See docs/workspace-image-migration-gap.md; --print resolves the plan without building." >&2
  exit 3
fi

# The build context copies the Plus tarball under its versioned name; keep the requested file
# there when the caller pointed somewhere else.
if [ "$tarball" != "$dest" ]; then cp -f "$tarball" "$dest"; fi

echo "==> base"
if [ "${SKIP_BASE:-0}" = "1" ] && docker image inspect "$base_ref" >/dev/null 2>&1; then
  # DSH-only upgrade: reuse the system layer. LibreOffice 25.8.7 lives in base, so a reused base
  # must already carry it.
  echo "    reusing $base_ref (SKIP_BASE=1)"
  base_id=$(docker image inspect -f '{{.Id}}' "$base_ref")
else
  base_id=$("${build_base[@]}")
  docker tag "$base_id" "$base_ref"
fi

echo "==> plus-cli-src ($plus_version)"
# Export to a tar then docker load: the buildkit->docker-store image write path stalls on this
# VM for the multi-GB plus layer (both gzip and zstd freeze mid-export); streaming to a file and
# loading avoids that path.
"${build_plus[@]}" >&2
src_id=$(docker load -i "$plus_tar" | sed -n 's/^Loaded image ID: //p' | head -1)
rm -f "$plus_tar"
docker tag "$src_id" "$plus_ref"

echo "==> runtime-files"
# The runtime layer needs a `COPY --from` source; tag the same filesystem instead of committing a
# container, which avoids the containerd commit path that can fail with `lease does not exist`.
docker tag "$src_id" "$runtime_files_ref"

echo "==> runtime"
# Export to a tar then docker load: under the buildx docker-container driver, -q, --iidfile and
# --load all fail to yield a reliable image id (measured: -q stdout empty, --iidfile empty, --load
# stalls the buildkit->docker-store write path). docker load -i reports "Loaded image ID: sha256:…"
# for an untagged image; extract that. --no-cache forces the IM/variant steps to re-run (a cached
# runtime layer silently skipped them); --progress=plain keeps their logs visible as direct evidence.
"${build_runtime[@]}"
final_id=$(docker load -i "$runtime_tar" | sed -n 's/^Loaded image ID: //p' | head -1)
rm -f "$runtime_tar"
if [ -z "$final_id" ]; then
  echo "error: runtime build load reported no image id" >&2
  exit 1
fi

docker tag "$final_id" "$image_repo:final-${stamp}"
docker tag "$final_id" "$image_repo:final"
docker tag "$final_id" "$image_repo:local"

# Only a candidate repository gets a binding. The production repository is rejected by the
# script, so a build that still names it cannot overwrite the release record with a local image.
if [ "$candidate_repository" = "1" ] && [ "$release_binding_mode" = "auto" ]; then
  echo "==> release binding"
  node "$here/scripts/release-binding.mjs" write \
    --tag "$image_repo:local" \
    --alias "$image_repo:final-${stamp}" \
    --alias "$image_repo:final" \
    --path "$release_binding"
  node "$here/scripts/release-binding.mjs" verify \
    --path "$release_binding" \
    --image "$image_repo:local" \
    --require-inputs \
    --require-image
fi

echo "==> done"
echo "  base=${base_id}"
echo "  src=${src_id}"
echo "  final=${final_id}  tags: final-${stamp}, final, local"
