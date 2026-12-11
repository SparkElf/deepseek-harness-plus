# 协作规范：跨技能引用与单一权威

本参考回答「技能之间怎么协作、怎么不互相复制」。单技能内部的拆分见 [authoring.md](authoring.md)，目录与 sections 机制见 [structure.md](structure.md)。

## 跨技能引用 = 技能名 + ref 路径

引用另一个技能的规则时，指向它的技能名与参考路径，不复制内容：

- 正文写法：`knowledge-base` 技能的 `references/graph.md`（技能名 + skill 相对 ref 路径），读者用 `skill({ name: "knowledge-base", ref: "references/graph.md" })` 加载。
- 同仓库/同包内可以直接相对链接：`[图谱流程](../knowledge-base/references/graph.md)`；链接必须可达（md-links 校验）。
- 跨包引用只写技能名 + ref 路径（运行时经注册表解析），不写死另一个包的磁盘路径——用户环境里包的安装位置不同。
- 入口的「相关技能」节列出协作技能与各自负责什么（exemplar：memory 的相关技能节指 knowledge-base 的 graph.md）。

## 单一权威 owner：不造第二权威

**一个事实只有一个家。**每条规则、判据、命令、阈值都有 owning 技能/参考；其他位置只放薄参考（一句话说明 + 链接），不放副本。

- 为什么：副本必然漂移。A 改了规则，B 的副本还是旧的，模型读到两份矛盾指令——这是已发生过的事故形态（技能中心摘要曾出现 frontmatter / catalog / i18n 三处不一致，修复方式就是确立单一来源）。
- 判定 owner：谁的任务用这条规则做决策，谁就是 owner。图标规范 owner 是画稿/渲染链的技能与代码；文档文风 owner 是 dsh-doc；技能编写规范 owner 是本技能。
- 薄参考的写法：「X 规则见 `<技能名>` 的 `references/y.md`」+ 一句话说明何时需要它。**不复述规则内容**，哪怕只复述一半。
- 需要引用对方规则做本地决策时，链接 + 本地增量（只写本技能特有的部分），不整段搬运。

## 工具组归属：sections 由 owning 技能声明

- 工具组的 sections 绑定写在**拥有该工具组的技能**里；借用工具的技能链接到 owner 的参考，不重新声明对方的 tools。
- 读 owner 参考即解锁其绑定组（`skill/reference-read` 事件按技能×参考对解锁）；这正是跨技能协作的正确姿势：要用对方的门控工具，走对方的 ref。
- 不要为了「方便」把别人的工具组抄进自己的 sections——那会造出第二个解锁权威，owner 改绑定时你的副本失效。

## 包内共享层：`_shared/`

同一包内多个技能共用的规则放一份共享层，各技能链接（exemplar：officecli `skills/_shared/` 的 chinese-typography / delivery-gate / officecli-cli / validation-gate，word/excel/pptx 三载体都引用它）：

- 共享层不是独立技能（不出现在 catalog），是包内参考目录；
- 载体技能正文写「三格式共享规则在 `../_shared/`」，按需 read；
- 共享规则改动只改一处，三个载体同时生效——这就是单一权威在包内的形态。

## 技能间边界与交接

- 兄弟技能在 description 里互相指认不触发边界（见 [authoring.md](authoring.md) 触发词工程），路由冲突在目录层就消解，不留到加载后。
- 职责不同的技能不合并：编写技能文件（本技能）与给部门/用户分配已有技能（平台管理侧 skill-provisioning 类）是两条链路、两个 owner；个人版没有平台管理后端时，本技能不引用其工具。
- 一个技能退役/合并时保留旧入口的解析（exemplar：officecli 把退役体裁映射到载体参考 `GENRE_REFERENCES`，旧命令名仍解析到新位置），不静默消失。

## 与仓库规范技能的关系

- 本技能管**技能形态**（目录、frontmatter、拆分、协作、发行）；句级文风、文档双语配对、README 规范归 `dsh-doc` / `dsh-prose-standard`。
- 技能落哪个包、随哪个 edition 发行归 `dsh-plugin-ownership-and-distribution`；技能中心扫描根与可见性排查归 `dsh-skill-discovery-links`。
- 这些技能在仓库 `.agents/skills/` 与运行时技能目录都存在；引用它们用技能名，不复制其规则正文。
