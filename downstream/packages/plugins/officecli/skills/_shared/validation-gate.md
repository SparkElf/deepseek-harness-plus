# 校验门禁（word / excel / pptx 共享）

**假设存在问题——QA 是找 bug，不是走确认流程。** 第一版产物几乎总有错；首检零问题只说明看得不够仔细。"validate 通过"不等于可交付。

## 结构校验共同循环

1. `officecli validate "$FILE"` — schema 检查。resident open 时安全；`validate` 自己会把待写编辑刷盘。任何 schema 错误 → 修复后复验。
2. `officecli view "$FILE" issues` — 空段落/空 sheet/空 slide、缺失 alt、溢出与格式异常。格式各自的告警语义见载体主技能（如 word 的 first-line-indent 告警在块式公文里是预期项）。
3. `officecli view "$FILE" outline` — 层级结构（标题树/sheet 清单/slide 序列），确认没有跳级、没有缺失的 TOC/分节。
4. `officecli view "$FILE" text` — 内容 QA：错字、转义泄漏（`\$`、`\t`、`\n` 字面）、占位符 token。大文件用 `--start/--end`（xlsx 加 `--cols`）分段。
5. 格式专属深检（各载体主技能）：word 字段结构 spot-check（PAGE/TOC/MERGEFIELD 看 `fldChar` 不看缓存文本）；excel 公式抽查 + 五类错误值 query + cachedValue 合理性；pptx 逐页视觉审计（Gate 3）。
6. 任何一项失败 → 修复 → **重跑完整循环**。一次修复常引出另一个问题；直到一个修复-复验循环零新增问题才算完成，不是最后一条命令退出 0。

## 诚实边界

`validate` 抓 schema 错误，不抓设计错误：层级错乱、假 Heading 字号、占位符当正文、封面空页脚、公式全错的工作簿都能通过 validate。抓这些靠视觉检查（`view html` / `screenshot`）与格式专属抽查。

## 问题归因（先归因再追）

- **[AGENT-ERROR]** 产物本身错 → 修产物。
- **[RENDERER-BUG]** 产物正确、某个查看器渲染不同 → 不追。先在用户的目标查看器里打开；那里正确就是查看器怪癖。
- **[SKILL gap]** 技能没教这条规则 → 提 issue。

## 跨查看器渲染怪癖（不要追）

- PAGE 字段重算前可能渲染字面 "Page"（判据是 `fldChar` 存在，不是数字）。
- TOC 缓存页码可能读作 "1 1 1 1"，F9/Word 打开后才正确。
- 饼图/环形图填充在部分查看器塌缩成单色（柱状/条形正常）；折线/柱状系列色可能偏离主题。
- 表单控件复选框可能渲染双框；OMML 公式基线可能跨查看器偏移（XML 相同）。

CLI 的结构检查（`###`、截断、占位文本、布局）始终是权威；颜色/字段/图表"看起来坏"先按上面归因。