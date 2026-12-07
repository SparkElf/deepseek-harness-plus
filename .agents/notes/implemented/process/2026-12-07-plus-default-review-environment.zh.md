# Agent Note: Plus 默认启用 auto-review 与执行环境选项

Status: implemented

[English](2026-12-07-plus-default-review-environment.md) | 中文

## Problem

Plus分发pin了`@deepseek-ai/dsh-experimental-auto-review`并把它列进完整profile的bundles，但personal与team edition从未挂载它，Auto permission preset的逐工具LLM审查因此保持关闭，插件管理器开关显示off。执行环境选项（`@deepseek-ai/dsh-client-ui-environment`）没有任何edition挂载，且official插件管理器即使启用也隐藏该bundle，部署没有可见入口发现或切换它。用户拍板这两项能力默认开启。

## Decision

默认值归edition bundle行所有：`personal`、`team`、`intranet-team`各自在`bundles`挂载`@deepseek-ai/dsh-experimental-auto-review`与`@deepseek-ai/dsh-client-ui-environment`，并在`packages`列名。auto-review没有`Config`/`enabled`字段——挂载其bundle即启用——因此不改任何official包默认值。`dshPlus.profile.dependencies`把environment族（`dsh-client-ui-environment`、`dsh-environment`、`dsh-environment-ssh`、`dsh-environment-ssh-config`、`dsh-tool-environment`）pin到已审runtime `0.2.3-alpha.4`；已发布包携带精确依赖，安装因此各解析唯一版本。bundle自身patch插入`environment`、`environment-ssh-config`、`tool-environment`与client行且不覆写config：SSH-config发现按用户`~/.ssh/config`的每个具体Host alias注册一个environment，tool-environment保持`switch`风格且`allowHostSwitch`为false，模型没有`change_host`工具。新patchSet条目`official-bundles-environment-visible`把environment bundle从`@deepseek-ai/dsh-official-bundles`的`HIDDEN_BUNDLES`移除；条目源链（`republish: false`），mirror经`linkOfficialPackages`从补丁源码构建该包，实验插件页因此列出其卡片。插件管理器开关仍是用户关闭这两项能力的出口。`tests/review-env-editions.spec.ts`守卫挂载集、族pin、无config插入与可见性patch条目；edition投影可解析门禁与boot零skip/waiting门禁覆盖组装后的profile。

## Alternatives considered

**改official包默认值。** auto-review没有enabled config，而改official environment或plugin-manager默认值会把Plus产品决策发给所有上游消费者。edition行加一个Plus patch把决策留在做出它的分发里。

**经Plus `cordis.patch.yml` insert层挂载environment族。** official bundle已按正确顺序插入四行；在Plus层重复插入会为一个composition造出两个owner。挂载bundle保持单一owner。

**保持environment bundle隐藏、只靠New Session选项。** 用户要求该能力在实验插件页可见可切换；隐藏bundle在那里没有关闭出口。

## Consequences

每个Plus edition启动审查门与environment注册表；boot门禁拒绝skip任一bundle或留行waiting的profile。environment卡片出现在实验插件页、与未排名的official选项同列，关闭它会移除New Session环境选项并停止注册SSH alias。mirror的`@deepseek-ai/dsh-official-bundles`构建必须在patch应用后切出，因为plugin-manager client bundle在构建时烘焙`HIDDEN_BUNDLES`。headless与其他official profile不受影响。

## Rollback

从三个edition移除两个bundle行与包名，去掉五个environment pin、`official-bundles-environment-visible`条目及其patch文件，并删除回归spec。已自行启用任一能力的profile在下次物化前保留自己的bundle行；插件管理器开关无需发版即可禁用能力。
