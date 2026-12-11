# @sparkelf/dsh-data-insight

English | [中文](README.zh.md)

This is the data-insight analysis skill carrier for DeepSeek Harness. It registers the `data-insight-analysis` skill as a bundled provider: hypothesis-driven deep analysis, attribution diagnosis, anomaly investigation, trend judgment and business-insight extraction, with seven insight lenses, a three-stage funnel, an insight quality formula (counter-intuitive × high-impact × actionable) and 40 domain reference files (horizontal functions + vertical industries).

### Deployment-form routing

The skill decides the deployment form before choosing a data source:

- **Team/managed form** (`dataops-query` present, i.e. `@sparkelf/dsh-dataops-managed` mounted alongside): platform data fetches are delegated to `dataops-query` under its query boundaries and table-selection strategy, with packed upfront confirmation, no re-confirmation inside the confirmed resource list, and re-confirmation only beyond it.
- **Personal form** (no query skill): only user-provided/uploaded data (CSV/Excel/pasted text) is analyzed; the skill states that query is unavailable and never substitutes external search or the SQL workbench for data fetches.

When the Host offers the systemPrompt service, the plugin registers a form-hint section (`data-insight:form`) derived from the presence of `dataops-query` in the skill catalog, re-derived on every `skills/change` so mounting or unmounting the managed integration flips the hint without a restart. An older Host without the service still gets the skill; the routing table in the skill body is the fallback.

### Ownership

The plugin owns the skill registration and the form-hint section. Query execution, DataOps credentials and the MCP transport belong to `@sparkelf/dsh-dataops-managed`; this package carries no authentication code and installs standalone in personal editions. The two skills keep their cross-referenced cooperation sections.
