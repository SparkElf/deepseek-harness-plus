# Bake entry for the workspace image

`docker-bake.hcl` defines the same three release layers as `scripts/build-workspace-final.sh`:

| Bake target | Dockerfile | Tags | Reads |
| --- | --- | --- | --- |
| `base` | `context/Dockerfile`, target `workspace-base` | `<repo>:base-py312` | node/python base images |
| `plus` | `context/Dockerfile.plus-cli-src` | `<repo>:plus-cli-py312-<version>`, `<repo>:runtime-files` | `<repo>:base-py312` |
| `runtime` | `context/Dockerfile.runtime-cli` | `<repo>:final-bake` | `<repo>:plus-cli-py312-<version>`, `<repo>:runtime-files` |

Bake cannot order these targets. Each one reads the previous layer by tag, and `depends_on` is a
compose-file field that the HCL loader ignores: a target with `depends_on` builds alone, and a group
containing all three builds them concurrently, so `plus` would look for `base-py312` before it
exists. `scripts/build-workspace-bake.sh` is the sequential driver. It builds `base`, `plus`, and
`runtime` in that order, records per-stage seconds and image facts, and writes the bake candidate
binding.

The shell entry remains the release path: it chains layers by image ID, tags `final-<stamp>`,
`final`, and `local`, and writes `acceptance/release-binding.json`. Bake never writes those tags.

## Commands

Run from `images/workspace`; `context` and the named gateway context resolve relative to that
directory.

```bash
cd images/workspace

# Resolve every target and print the build definition; builds nothing.
docker buildx bake --print

# Full chain: base -> plus -> runtime, sequential, with a build report and candidate binding.
./scripts/build-workspace-bake.sh

# Plan only: print the resolved targets, tags, and missing inputs.
./scripts/build-workspace-bake.sh --print

# One target. The two tags it reads must already exist locally.
docker buildx bake --allow=network.host base --load
docker buildx bake --allow=network.host plus --load
docker buildx bake --allow=network.host runtime --load
```

Every target sets `network = "host"` to match the shell entry's `docker build --network host`.
buildx 0.30 requires the explicit `--allow=network.host` grant before it runs those build
containers; without it the build stops with `ERROR: additional privileges requested`.

The default group contains only `runtime`. A bare `docker buildx bake` therefore builds the final
layer against whatever `base-py312` and `plus-cli-py312-<version>` tags already exist; it does not
build the chain.

The default repository is `dataops-ai-workspace-candidate`, and no tag is ever pushed. A production
repository must be named explicitly:

```bash
IMAGE_REPOSITORY=registry.example.com/dataops/workspace-candidate ./scripts/build-workspace-bake.sh
```

## Release binding

The driver writes `acceptance/release-binding-bake.json`; the shell entry keeps
`acceptance/release-binding.json`. The two records name different images and different build
entries (`build.script`), and neither overwrites the other.

`image` records both digest layers:

- `localRepoDigest` is always the repo digest Docker stores for the local image. For a local build
  it equals the image config digest (`imageId`); it is reproducible only when a rebuild produces
  the same config.
- `digest`, `digestSource`, and `digestKind` name the authoritative digest. Without a push they
  are the local repo digest with `pushed: false`.
- `--pushed` is accepted only for a registry-qualified repository and only when Docker already
  stores a repo digest whose value differs from the local image id. That value is a registry
  manifest digest; a local config digest is never promoted to one.
- `verify --require-registry` re-queries the exact recorded digest with
  `docker buildx imagetools inspect`. A pushed binding therefore fails verification when the
  registry cannot confirm the digest.

This host has no registry credentials, so the bake binding is written with `pushed: false`. The
local digest is evidence of the bytes in this Docker store, not of a registry manifest:

```bash
node scripts/release-binding.mjs verify \
  --path acceptance/release-binding-bake.json \
  --image dataops-ai-workspace-candidate:final-bake \
  --require-inputs --require-image
```

## Registry cache

No cache is configured by default. `REGISTRY_CACHE` is an opt-in layer-cache namespace, not an
image destination:

```bash
REGISTRY_CACHE=registry.example.com/dataops/workspace-cache ./scripts/build-workspace-bake.sh
```

That writes `cache-to` metadata under `<REGISTRY_CACHE>/{base,plus,runtime}` and reads it back on
the next host. It does not push an image. Pushing is a separate explicit operation and needs a
registry-qualified repository:

```bash
docker buildx bake --push --allow=network.host \
  --set IMAGE_REPOSITORY=registry.example.com/dataops/workspace-candidate runtime
```

The six BuildKit cache mounts in the Dockerfiles (`dsh-pnpm-store`, `dsh-pnpm-meta`,
`dsh-npm-cache`, `dataops-workspace-npm`, `dataops-workspace-pip`, `dataops-sidecars-npm`) stay
host-local; a registry cache shares layers, not those mounts. A cold second host still pays the
first `pnpm install`; the cold baseline is 2.46GB for `source-deps` and 1.11–1.68GB for the Plus
layer.

## Build content

The `plus` target runs the native-alignment one-shot flow: `npm install -g <Plus tarball>` installs
the CLI, then `dsh-plus install --edition team --dsh-root /opt/dsh-source` projects the profile,
applies the patch set, runs the official build, installs the profile (which declares
`@sparkelf/dsh-plus` itself, so pnpm installs the carrier), and relinks official packages. The
materialized `profiles/plus` directory is renamed to the runtime's `dataops-web` name, and
`apply-plus.sh repair` adds the DataOps-only `@sparkelf/dsh-dataops-im` bundle row, repairs the
compiled chat bundle, flattens slots, and runs build-only cleanup. See
[the new mechanism design](../../docs/design/workspace-image-new-mechanism.md).

## Boundaries

- `runtime` tags `final-bake`, never `final` or `local`. A bake run cannot overwrite a rollback tag
  by accident.
- A bare bake target has no post-build hook. Only `scripts/build-workspace-bake.sh` writes the bake
  candidate binding.
- Multi-architecture output is not validated. Several stages download architecture-specific
  assets; set one platform at a time until an arm64 acceptance run exists.