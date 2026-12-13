# Agent Note: runtime 镜像导出 tar 再 load；给 service 喂 marker 版本半

Status: implemented

[English](2026-12-13-image-tagging-tar-load-source-ref-version.md) | 中文

## Problem

工作区镜像 build 的 runtime 层无法 tag：buildx docker-container driver 下 `docker build -q` stdout 不输出 image id、`--iidfile` 保持空、`--load` 在本机 stall buildkit→docker-store 写路径，故 `docker tag "$final_id"` 收空引用。缓存的 runtime 层还静默跳过 IM/variant 安装步，致镜像缺 `/opt/dsh-im` 与 `im-test` variant。另 verify 的 service calls 报 `DSH_PROFILE_SOURCE_MISMATCH`：service `ensure_contract` 比 `profile_release_version`（marker `+` 前版本半）vs `DATAOPS_DSH_PROFILE_SOURCE_REF`，但 verify 喂含 digest 的全 marker。

## Decision

runtime build 导出 tar（`--output type=docker,dest=…`），`docker load -i` 对无 tag 镜像报 `Loaded image ID: sha256:…`；用 `sed 's/^Loaded image ID: //p'` 提取 id（plus 层 `src_id` 与 runtime 层 `final_id` 同式）。`--no-cache` 强制 IM/variant 步重跑，`--progress=plain` 保留其日志作直证。verify 读镜像 `.dataops-source-ref` 并喂 `DATAOPS_DSH_PROFILE_SOURCE_REF` 版本半（`split('+')[0]`），匹配 `ensure_contract` 所比。

## Alternatives considered

`--iidfile` 先试，docker-container driver 下保持空；`--load` stall 同一写路径（plus 层早已用导出 tar 避开）。喂全 marker 给 service 被拒，因 contract 只比版本半（build 时固定、不能知 digest）。瞎造 `im-test` variant 被拒；variant 从 checked-in `profile-variants/im-test` COPY，IM connector 按 pin 版本装。

## Consequences

build 不论 buildx exporter 均可靠 tag，IM/variant 步在 plain 日志直证而非从缓存层推断。service source-ref 期望是 marker 版本半非全 marker；喂全 marker 每个 service call 失配。负对照断言 id 提取拒空/仅 tagged load 输出，且版本半异于全 marker。