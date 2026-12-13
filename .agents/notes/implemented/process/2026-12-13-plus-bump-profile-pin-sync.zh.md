# Agent Note: plus-family bump 须同步 reviewed profile pin，而非仅 member ranges

Status: implemented

[English](2026-12-13-plus-bump-profile-pin-sync.md) | 中文

## Problem

plus-family bump 移动了每个 member 的 `version` 与 distribution 对 member 的 `workspace:>=` ranges，却把 `dshPlus.profile.dependencies` 对 plus-family member 的具体 pin 留在旧版本。registry 消费者装 bumped distribution 时解析到公共 registry 从未携带的 plus-line 版本，`pnpm` 报 `NO_MATCHING`。该缺陷在 rc.1 批暴露两次：先 knowledge-base 与 cockpit-3d-generator pin（#911 手工修），后五个 plus-line pin（bot-agent、mcp-server、proactive-toggle、skill-center、web-runtime-compat）于公共 registry 验收在 `@sparkelf/dsh-web-runtime-compat@0.2.9-alpha.272` 失败时。本地 verdaccio 验收曾绿，因旧 plus-line 版本暂存于此，掩盖了陈旧 pin。

## Decision

`bump-plus` 经纯导出 `syncProfileMemberPins` 把 reviewed `dshPlus.profile.dependencies` 对每个 plus-family member 的 pin 移到 family 版本，与 member-range 移动并行。自有版本线的 downstream 插件（knowledge-base、cockpit-3d-generator、mineru、officecli）非 plus-family member，保留其 pin。全类一致性扫断言每个具体 plus-family pin 拼出公共 registry 携带的版本。陈旧 `0.2.9-alpha.273` distribution 被 deprecate 指向 `0.2.9-alpha.274`；plus-line `0.2.9-alpha.273` 构建留存发布（无害，被新 distribution 正确 pin）。

## Alternatives considered

每 release 手工补五个 pin（#911 法）被拒：它让 bump 工具仍能再忘 pin，正是第二轮发生的方式。把 profile pin 指 `workspace:>=` ranges 被拒，因 reviewed 部署表要求精确版本。跳过公共 registry 验收而信本地 verdaccio 装被拒，因本地 registry 暂存了公共 registry 从未携带的版本，掩盖缺陷。

## Consequences

bump 工具是 family 版本的唯一权威：member 版本、member ranges、reviewed profile pin 同步移动，故无 release 能发出一个自身 install 命令解析到未发布 sibling 的 distribution。本地暂存 registry 是打包便利，非验收口径：仅本地暂存的版本不得当作已发布。公共 registry 验收是暴露陈旧 pin 的闸，因它解析的正是消费者解析的。