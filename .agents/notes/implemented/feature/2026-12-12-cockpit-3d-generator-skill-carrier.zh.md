# Agent Note: 以 bundled 载体安装 cockpit-3d-generator 技能并做内网融合

Status: implemented

[English](2026-12-12-cockpit-3d-generator-skill-carrier.md) | 中文

## 问题

用户上传 `cockpit-3d-generator` 技能包（3D/2.5D 数字孪生驾驶舱大屏），要求装到 DSH Plus 个人版与团队版，团队版要做好依赖托管、默认模板、组件录入、技能融合。技能包自带铁律禁止内网/真实业务原样展开：其参考示例加载公网 CDN（cdnjs 的 three r128、jsdelivr 的 echarts/chart.js/echarts-gl、unpkg 的 deck.gl/lucide、Tailwind Play、Google Fonts、DataV/geojson.cn 在线升级），而 DataOps 驾驶舱宿主合同（`assertCockpitHtml` + CSP）拒绝任何外链 script/link/img/@import，且宿主自己注入 ECharts/运行时。原样安装会产出宿主拒收、且在隔离内网泄漏外网请求的驾驶舱。

## 决策

以第一方 bundled 技能载体 `@sparkelf/dsh-cockpit-3d-generator`（`downstream/packages/plugins/cockpit-3d-generator`）拥有该能力，沿用 `@sparkelf/dsh-frontend-dev` 先例：一个 Cordis 插件（`inject=['skills']`）登记一个 bundled provider（`source:'bundled'`、`BUNDLED_SKILL_RANK`、绝对 `SKILL.path`），资源经 `files` 白名单随包发行，挂载于 personal/team/intranet-team 三 edition 的 `bundles`+`packages`+pin 表。警官版刻意不挂（字面范围：用户只点个人+团队；deferred）。

融合而非原样展开。`scripts/provision-vendor.mjs` 从 npmmirror 拉取 pinned 库字节（three@0.128.0 UMD、echarts@5.5.0、echarts-gl@2.0.9、chart.js@4.4.1、deck.gl@8.9.36、lucide@0.460.0）落到随包提交的 `vendor/`＋sha256 manifest，复用工作区镜像 `provision-vendor-assets` 合同。`scripts/fuse-examples.mjs` 把这些字节内联进全部 11 份示例，对唯一真用 Tailwind utility 的示例（celadon）预编译静态 CSS、其余去除形同虚设的 Play CDN，去 Google Fonts，禁用在线 GeoJSON 升级（内置离线兜底为权威），演示文案中性化为万相，并加驾驶舱宿主合同标记。因宿主注入 ECharts，`--hosted` 变体为 DataOps 登记模板剥离内联 echarts。`references/intranet-local-profile.md` 记录已验证宿主映射，为团队模式强制前置加载；`scripts/audit_cockpit.py` 补公网 CDN 泄漏与外链资源 tag 检查，并把不可变 vendor 块从示例代码质量面剥离。

团队默认经 DataOps builtin seed 路径登记：`backend/src/artifact-template/builtin-cockpit3d.ts`＋`builtin-cockpit3d/` raw HTML（8 份 hosted 模板：旗舰＋G1/G2/G3/P1/P2/P3/P4 代表；6 份组件：three-extrude-geo3d、tactical-perimeter-rings、director-tour、temporal-replay-24h、pure-map-toggle、hud-card-craft），幂等 seed（只增不改），由 `copy-runtime-assets.mjs` 复制到 dist。载体经 edition bundles（`apply-plus.sh restore_edition_bundles`）到达内网团队工作区镜像，与 frontend-dev 完全一致——无需镜像 pin/翻译/required-plugins 改动。

## 被拒替代

把技能塞进 `@sparkelf/dsh-client-ui-skill-center` 被拒：膨胀各 edition 基座包，违背独立载体先例。软链到工作区 `.agents/skills` 或设 `customSkillDirs` 被拒：那是本机发现机制，非随 edition 版本化发行的制品，且 `writeCapabilityPatch` 会整文件覆盖 profile patch 条目。模板仅走运行时 `POST /api/artifact-templates/package` 登记被拒：不随仓版本化、镜像重建不携带。本次就把 three 迁宿主 vendor pin 0.165.0 ESM 被拒：r128→r165 色彩管理/灯光/材质 API 漂移会危及 11 份复杂示例已调好的视觉工艺；r128 UMD 内联保真，迁移另立 follow-up。把 chart.js/deck.gl/lucide 替换为 echarts/three/SVG 被拒：重写量大；按原版本 vendor 内联（宿主先例：`nanning-geo3d` 内联 echarts-gl）。

## 后果

全部 11 份融合示例自包含、离线：零公网 CDN、零外链资源 tag，并带宿主合同标记，个人原型可直发团队驾驶舱无需返工（一套资产、parity）。团队默认演示文案为万相中性；P1–P4 警务风格保留为技能内 opt-in 模块；深色 cockpit 内容是宿主既成分层（门户 chrome 仍守白底蓝点 token 铁律）。团队默认地图只用 450100/450000 并标来源；china/world GeoJSON 待审图号合规审查，deferred。vendor 字节不可变、有归属；deck.gl 内含 h3-js `<script src>` 子串的文档串被中和为同源 inert 路径，避免触发宿主合同正则；审计质量面剥离 vendor 块（实际外网请求以运行时 resource-timing 检查为准）。

## 验证

`tests/resources.spec.ts`（3 测试）与 `packages/bundle/plus/tests/cockpit-3d-editions.spec.ts`（5 测试）通过；`verify-plus-governance` 通过；扩展版 `audit_cockpit.py` 报 11/11 PASS。DataOps `tests/unit/artifact-template-cockpit3d.test.ts`＋既有组件套件通过（10 测试）；后端 `tsc --noEmit` 通过。ego-browser 离线渲染融合示例，断言零外网请求与 1280x720/1920x1080 双分辨率 100vh 零裁切（证据 `/root/.dsh/evidence/cockpit-skill-install/`）。登记套件 `tests/skill.spec.ts` 导入 Host 载体入口，需已构建 workspace lib（CI 构建），与 frontend-dev 载体套件一致。真机团队 seed/门户渲染验收待环境；判据记录于融合 profile。

## 相关

- `downstream/packages/plugins/cockpit-3d-generator/` 载体、vendor、融合/审计脚本、融合 profile。
- `downstream/packages/plugins/frontend-dev-skills/` bundled 载体先例。
- Agent Note [skill-authoring 元技能](2026-12-10-skill-authoring-meta-skill.zh.md)（本载体遵循的技能编写规范）。
- `downstream/packages/plugins/artifact-app/` 驾驶舱宿主合同（`templates.ts`、`api.ts`）与 `artifact-app-authoring` 发布合同权威。
- DataOps `backend/src/artifact-template/builtin-cockpit3d.ts`、`artifact-template.service.ts` seed、`backend/scripts/copy-runtime-assets.mjs`。
- Deferred（融合 profile §6）：权威坐标系、GB28181/视频下钻、内网瓦片源、china/world 审图号审查、three 0.165.0 ESM 迁移。