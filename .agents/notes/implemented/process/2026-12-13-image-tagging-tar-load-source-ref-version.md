# Agent Note: Export the runtime image to a tar and load it; feed the service the marker's version half

Status: implemented

English | [中文](2026-12-13-image-tagging-tar-load-source-ref-version.zh.md)

## Problem

The workspace image build's runtime layer could not be tagged: under the buildx docker-container driver, `docker build -q` prints no image id to stdout, `--iidfile` stays empty, and `--load` stalls the buildkit-to-docker-store write path on this host, so `docker tag "$final_id"` received an empty reference. A cached runtime layer also silently skipped the IM/variant installation steps, leaving the image without `/opt/dsh-im` and the `im-test` variant. Separately, the verify's service calls failed `DSH_PROFILE_SOURCE_MISMATCH`: the service `ensure_contract` compares `profile_release_version` (the marker's version half, before `+`) against `DATAOPS_DSH_PROFILE_SOURCE_REF`, but the verify fed the full marker including the digest.

## Decision

The runtime build exports to a tar (`--output type=docker,dest=…`) and `docker load -i` reports `Loaded image ID: sha256:…` for an untagged image; the id is extracted with `sed 's/^Loaded image ID: //p'` for both the plus layer (`src_id`) and the runtime layer (`final_id`). `--no-cache` forces the IM/variant steps to re-run, and `--progress=plain` keeps their logs visible as direct execution evidence. The verify reads the image's `.dataops-source-ref` and feeds `DATAOPS_DSH_PROFILE_SOURCE_REF` the version half (`split('+')[0]`), matching what `ensure_contract` compares.

## Alternatives considered

`--iidfile` was tried first and stays empty under the docker-container driver; `--load` stalls the same write path the plus layer already avoids by exporting a tar. Feeding the full marker to the service was rejected because the contract compares only the version half, which is fixed at build time and cannot know the digest. Blindly creating the `im-test` variant was rejected; the variant is copied from the checked-in `profile-variants/im-test` and the IM connector installed at the pinned version.

## Consequences

The build tags reliably regardless of the buildx exporter, and the IM/variant steps are evidenced in the plain log rather than inferred from a cached layer. The service source-ref expectation is the marker's version half, not the full marker; a full-marker feed mismatches every service call. The negative controls assert the id extraction refuses an empty or tagged-only load output and that the version half differs from the full marker.