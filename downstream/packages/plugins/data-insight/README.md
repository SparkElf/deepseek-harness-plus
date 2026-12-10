# @sparkelf/dsh-data-insight

## 中文

这是 DeepSeek Harness 的数据洞察分析技能承载插件。它把 `data-insight-analysis` 技能作为 bundled provider 注册进技能目录：假设驱动的深度分析、归因诊断、异常排查、趋势研判与业务洞察提炼，配套七大洞察思维、三阶漏斗（定锚找茬/剥层去伪/验因剪枝）、好洞察质检公式（反直觉×高影响×可干预）与 40 个领域参考文件（横向职能域 + 纵向行业域）。

### 取数形态路由

技能先判部署形态再选数据来源：

- **团队/受管形态**（`dataops-query` 在场，即同时挂载 `@sparkelf/dsh-dataops-managed`）：平台业务数据委托 `dataops-query` 取数，遵守其问数边界与选表策略，多轮分析按「前置打包确认/清单内免重复确认/超范围才重新确认」协同。
- **个人版形态**（无问数）：仅分析用户提供/上传的数据（CSV/Excel/粘贴文本），明确提示问数不可用，严禁以外部搜索或 SQL 工作台替代取数。

插件在 Host 提供 systemPrompt 服务时注册一个形态提示 section（`data-insight:form`），按技能目录中 `dataops-query` 的在场与否动态更新；技能目录变化（`skills/change`）即重新判定，挂载/卸载受管集成无需重启。没有 systemPrompt 服务的旧 Host 仍获得技能本体，形态路由由技能正文的路由表兜底。

### 所有权

插件拥有技能注册与形态提示 section。问数执行、DataOps credential 与 MCP transport 归 `@sparkelf/dsh-dataops-managed`；本包不含任何认证代码，个人版可独立安装。两技能的协同片段互引：本技能的「与 dataops-query 技能的协同规则」与 dataops-query 的「与 data-insight-analysis 技能的协同」。

## English

This is the data-insight analysis skill carrier for DeepSeek Harness. It registers the `data-insight-analysis` skill as a bundled provider: hypothesis-driven deep analysis, attribution diagnosis, anomaly investigation, trend judgment and business-insight extraction, with seven insight lenses, a three-stage funnel, an insight quality formula (counter-intuitive × high-impact × actionable) and 40 domain reference files (horizontal functions + vertical industries).

### Deployment-form routing

The skill decides the deployment form before choosing a data source:

- **Team/managed form** (`dataops-query` present, i.e. `@sparkelf/dsh-dataops-managed` mounted alongside): platform data fetches are delegated to `dataops-query` under its query boundaries and table-selection strategy, with packed upfront confirmation, no re-confirmation inside the confirmed resource list, and re-confirmation only beyond it.
- **Personal form** (no query skill): only user-provided/uploaded data (CSV/Excel/pasted text) is analyzed; the skill states that query is unavailable and never substitutes external search or the SQL workbench for data fetches.

When the Host offers the systemPrompt service, the plugin registers a form-hint section (`data-insight:form`) derived from the presence of `dataops-query` in the skill catalog, re-derived on every `skills/change` so mounting or unmounting the managed integration flips the hint without a restart. An older Host without the service still gets the skill; the routing table in the skill body is the fallback.

### Ownership

The plugin owns the skill registration and the form-hint section. Query execution, DataOps credentials and the MCP transport belong to `@sparkelf/dsh-dataops-managed`; this package carries no authentication code and installs standalone in personal editions. The two skills keep their cross-referenced cooperation sections.