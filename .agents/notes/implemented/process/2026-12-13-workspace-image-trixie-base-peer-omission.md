# Agent Note: The workspace image defaults to trixie and tolerates intentional peer omissions

Status: implemented

English | [中文](2026-12-13-workspace-image-trixie-base-peer-omission.zh.md)

## Problem

The rc.1 workspace image regressed its OS base from trixie to bookworm because `build-workspace-final.sh` defaulted `DEBIAN_SUITE` to `bookworm`. The knowledge-base native engine (`@relate/relate-linux-x64` `librelate_ffi.so`) requires `GLIBC_2.39`, and bookworm carries 2.36, so `dlopen` failed and the knowledge-base bundle stayed inactive — a fatal regression for the team edition. Separately, the full peer sweep failed `MISSING(3)`: the cua driver packages (`dsh-cua-macos`, `dsh-cua-windows`, `dsh-experimental-computer-use-cua-driver-native`) declare a hard, non-optional peer on `@deepseek-ai/dsh-computer-use`, a capability the team image deliberately omits as an 11-byte placeholder. The boot assertion already proves neither computer-use package mounts, so the missing peer is runtime-harmless, but the sweep had no way to know the omission was intentional.

## Decision

`build-workspace-final.sh` defaults `DEBIAN_SUITE` to `trixie` (GLIBC 2.41), keeping bookworm available only as an explicit override for legacy rollback with a separate base tag. The peer sweep reads an intentional-omission allowlist (`peer-omissions.mjs`): each entry names the omitted peer, the exact packages allowed to declare it, and why the absence is harmless. The sweep skips a missing peer only when both the peer and the declarer match an entry; a missing peer outside the allowlist still fails the gate. The allowlist is injected into the in-container sweep source at runtime from the single checked-in constant, replacing the former hardcoded base64 script. The upstream peer declarations are not changed, avoiding a republish generation chain.

## Alternatives considered

Marking the upstream cua peer `optional` was rejected: it changes upstream peer semantics and triggers a republish generation chain for a deployment-specific omission. Skipping every peer on an omitted capability regardless of declarer was rejected as too broad; the allowlist is precise to the peer and its known declarers so an unexpected declarer still reds. Keeping bookworm as the default and passing `DEBIAN_SUITE=trixie` per build was rejected because the native engine floor makes trixie the correct default, and a per-build env is exactly the step the rc.1 build forgot.

## Consequences

The OS base default now matches the native engine floor, so a build that forgets the suite env still produces a loadable knowledge-base. The intentional-omission allowlist is the single source the sweep injects, and its negative control (a non-allowlisted missing peer still fails) keeps the gate honest. The dataops build driver's in-flight host-materialization change is orthogonal to the base selection and is not touched by this decision.