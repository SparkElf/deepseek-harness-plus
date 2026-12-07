# Agent Note: 技能行操作收进溢出菜单，删除走确认弹窗

Status: implemented

[English](2026-12-07-skill-row-overflow-and-delete-confirmation.md) | 中文

## Problem

技能市场行在模型调用开关与溢出菜单按钮之外还摆着一个可见的上架主按钮，行面把营销主操作混进了管理列表；用户截图报障要求更安静的已安装行形态：所有次级操作收进「⋯」菜单。删除则走原生 `window.confirm`，页面无法给它主题化也无法截图，且删除失败会把整个列表替换成页面错误态，而不是保留行并报告失败。

## Decision

仅在 `packages/plus/ui-skill-center` 内：行面只留开关与溢出菜单按钮，菜单依次容纳上架/重新提交或取消共享（可共享的非内置行）、详情、以及以 `separatorBefore` hairline 分隔的危险删除操作。删除门槛仍按来源判定：内置行渲染禁用的删除项并带 `disabledReason`（内置技能不可删除），规则以 tooltip 可被发现；符号链接与无路径行保持隐藏该项；拥有真实文件的技能得到可用的危险项。这取代了[技能中心分类色块市场](2026-12-04-skill-center-market-ui.zh.md)的行操作布局——后者把上架主按钮保持内联。

页面以 `Modal` 确认弹窗取代 `window.confirm`：弹窗点名该技能（`delete.confirm` 带 `{name}`）并说明可恢复的 `.trash` 移动；危险 footer 按钮沿用工作区删除弹窗确立的错误墨色 outline 处理。确认后调用既有删除路由并重新加载列表；失败则关闭弹窗、保留行，并经一个 `createDeleteNoticeSource()` 报告到 `shell.overlay` 条目（`DeleteNotice.tsx`），警告 toast 因此不随发起删除的面板离开而消失。成功删除不弹横幅：刷新后行消失本身就是确认。详情内页保留自己的动作行不变，host 删除路由不动。

## Alternatives considered

**上架主按钮保持内联。** 2026-12-04 的决策以「上架是行的主操作、specs 定位可见按钮」为由否决了收进菜单。用户明确指令反转了该判断：行是管理面，上架是次级操作，specs 改为先打开菜单。

**失败用页面内 toast。** 否决：用户离开面板通知就消失，UI 反馈规则要求应用级宿主；`shell.overlay` 是既有席位（ui-schedule 的删除 toast、bot-agent 的归档守卫）。

**带确认勾选框的 `RiskConfirmation`。** 否决：移动可从 `.trash` 恢复，普通确认弹窗与风险相称；勾选框门槛属于不可逆操作。

**内置行隐藏删除项。** 否决，改用禁用项加原因：任务允许两者，而禁用 tooltip 把内置规则教给用户，而不是让菜单悄悄变短。

## Consequences

每个来源分组里，行都读作一个开关加一个菜单。publish/plaza/scope specs 先打开溢出菜单再定位上架/重新提交/取消共享，styles spec 移除已删除的 `.rowCta` 触控目标断言，新增 specs 覆盖确认流程（取消、确认并重载、进行中状态、失败报告）与通知源/overlay。包新增一个 `shell.overlay` 注册与 `ui-layout` 项目引用；`dsh.client.inject` 声明 layout 边。host 路由仍自行解析路径，因此 UI 门槛是呈现层，不是信任栅栏。