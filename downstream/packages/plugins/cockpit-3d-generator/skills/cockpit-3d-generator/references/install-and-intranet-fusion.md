# Skill Import & Intranet / Offline Fusion Guide (`技能导入与内网离线融合规范`)

This document defines how an Agent should import, install, and adapt `cockpit-3d-generator` across two deployment environments:

1. **External / Public Prototype Mode (`外网原型开发模式`)**: Ready out of the box.
2. **Intranet / Offline & Real-Data Production Mode (`内网离线与真实数据生产模式`)**: **NEVER unpack verbatim (`严禁原样展开`)**. The installing Agent MUST inspect the target workspace/intranet environment and fuse this skill with local specs, SDKs, dependency mirrors, and linkage protocols before finalizing installation.

---

## 1. Two-Mode Import Decision Gate

When an Agent receives `cockpit-3d-generator.zip` to install into a user's workspace or Agent skill directory, determine the target mode first:

| Mode | Typical Scenario | Installation Behavior |
| :--- | :--- | :--- |
| **Mode A: Public Prototype (`外网原型`)** | Rapid demos, design reviews, standalone single-file HTML prototypes on an internet-connected machine. | Unpack directly into the Agent's skills directory (`SKILL.md`, `references/`, `assets/`, `examples/`, `scripts/`). Public CDN links (`Three.js`, `Chart.js`/`ECharts`, Tailwind) + bundled `assets/geojson/` work immediately. |
| **Mode B: Intranet / Offline / Production (`内网离线与真实业务`)** | Police/government/enterprise intranets, air-gapped networks, real-data integration, or embedding into an existing engineering repository / portal. | **DO NOT unpack verbatim.** Execute the **5-Point Intranet Audit & Fusion Protocol** below, generate a local `references/intranet-local-profile.md` (and update `SKILL.md` routing if needed), and adapt templates/audit rules to the host environment. |

If the user has not stated whether the target environment is external or intranet/offline, **ask one concise question** before installing: whether this skill will be used for external rapid prototyping or integrated into an intranet/offline production workspace.

---

## 2. Mandatory 5-Point Intranet Pre-Install Audit & Fusion Protocol

Before finalizing installation in an intranet or production repository, the installing Agent MUST proactively scan the host workspace, ask the user for missing internal docs/specs, and fuse all five dimensions below:

### 2.1 Real Data Integration Specs (`接真实数据规范`)
Inspect the workspace (e.g., `docs/`, `api/`, `src/services/`, OpenAPI/Swagger specs, `.env*`) and check with the user:
- **API & Push Protocols**: Are metrics and spatial layers served via REST, GraphQL, WebSocket, SSE, or MQ/STOMP? What are the base URLs, versioning rules, and unified response envelopes (e.g., `{ code, data, message }`)?
- **Authentication & Security**: How are tokens, cookies, SSO headers, CSRF tokens, or domestic crypto (e.g., SM2/SM4 payload encryption, request signing) injected?
- **Data Dictionary & Spatial Coding**: What standard codes are used for administrative divisions (`adcode` / GB/T 2260), alarm categories, alert levels, unit IDs, and coordinate systems (`WGS84` vs. `GCJ-02` vs. `BD-09` vs. `CGCS2000`)?
- **Adapter & Fallback Architecture**: Replace hardcoded demo arrays with a decoupled `DataAdapter` / `Service` layer supporting polling intervals, incremental WebSocket patching, stale-data indicators, and graceful degradation when an endpoint times out.

### 2.2 Cross-Application & Portal Linkage (`如何联动应用`)
Inspect how the cockpit coexists with surrounding intranet applications:
- **Container Integration**: Is the cockpit deployed standalone, embedded via `<iframe>` (requiring `window.postMessage` auth/theme/filter bridges), or mounted as a micro-frontend (`qiankun`, `MicroApp`, `Wujie`, `Module Federation`) with explicit `bootstrap / mount / unmount` lifecycles?
- **Business System Drill-Down (`业务联动跳转`)**: How should clicking a 3D map marker, alarm card, or district trigger external intranet apps—such as 110 dispatch consoles, video surveillance players (`GB/T 28181`, RTSP-to-WebRTC/FLV/HLS gateways), case-handling systems, or command chat?
- **Bi-Directional State Sync**: Document shared URL query params, global event buses, SSO session renewal, and permission/RBAC visibility rules (e.g., district-level users only seeing their own jurisdiction).

### 2.3 Intranet Offline Dependency Hosting (`内网离线托管必要依赖`)
In air-gapped or intranet environments, **zero public CDN requests are permitted**. The Agent must verify and remap every external dependency:
- **Public URLs to Eliminate**:
  - `https://cdn.tailwindcss.com/...` (never use runtime Tailwind Play CDN in production/intranet; pre-compile via Tailwind CLI / PostCSS or use the host CSS framework)
  - `https://cdnjs.cloudflare.com/...` / `https://cdn.jsdelivr.net/...` (`three.min.js`, `chart.umd.min.js`, `echarts.min.js`)
  - `https://geo.datav.aliyun.com/...` (use bundled `assets/geojson/` or internal GIS boundary services)
  - External Google Fonts / icon CDNs / online map tile hosts
- **Dependency Sourcing Inspection**: Check `.npmrc`, `package.json`, `pnpm-lock.yaml`, `vite.config.*`, `webpack.config.*`, or internal DevOps docs to determine how dependencies are obtained:
  1. **Private npm Registry** (Nexus / Verdaccio / JFrog Artifactory): install pinned versions of `three`, `echarts` / `chart.js`, etc.
  2. **Internal Static Mirror / Intranet CDN**: replace public `<script>` / `<link>` URLs with verified intranet mirror URLs.
  3. **Local `vendor/` Offline Bundle**: bundle minified UMD/ESM scripts, fonts (`.woff2`), and GeoJSON locally inside the project or single-file build.
  4. **Offline GIS & Tiles**: if satellite/street basemaps are needed, bind to the intranet WMTS/WMS/XYZ tile server or keep the bundled offline `assets/geojson/` + procedural canvas textures.

### 2.4 Intranet Cockpit SDK & Coding Standards Fusion (`内网驾驶舱 SDK 与代码规范融合`)
Check whether the intranet already provides an internal engineering foundation:
- **Existing Cockpit / GIS / 3D SDKs**: Does the organization already maintain a cockpit shell SDK (header, auth, screen scaling `scale` / `rem` / `vw` adapter), a 3D/GIS SDK (e.g., internal Three.js wrapper, Cesium, Mars3D, Mapbox/MapLibre, SuperMap), or a chart wrapper?
- **Framework & Language**: Is the host repo Vue 3 (`<script setup>`), React 18+, Angular, or TypeScript?
- **Code Quality & Design Tokens**: Inspect `.eslintrc*`, `prettier.config.*`, `stylelint`, `tsconfig.json`, CSS variable token files, and internal component libraries (Element Plus, Ant Design, Arco, internal UI kit).
- **Fusion Priority Rule (`融合优先级原则`)**:
  - **Host Constraints Win on Architecture & Compliance**: Framework, SDK lifecycle, auth/security, API contracts, linting, and offline hosting MUST follow the intranet's standards.
  - **This Skill Wins on Visual Craft & Spatial UX**: Preserve this skill's core strengths—non-generic visual styles (`G1`–`G3`, `P1`–`P4`), porcelain/PBR lighting & material craft, adaptive left/right information density, Pure Map collapse/expand, Director Tour, 24h Temporal Replay, 3D Tactical Perimeter Rings, and zero-clipping `100vh` discipline—re-expressed inside the host's SDK/component architecture rather than dumping raw standalone HTML.

### 2.5 Agent Fusion Execution Workflow (`Agent 导入融合标准流程`)

When asked to import or install `cockpit-3d-generator.zip` into an intranet/production environment, the Agent MUST follow these 5 steps in order:

1. **Scan the Host Environment (`环境体检`)**:
   - Inspect root config files (`package.json`, `.npmrc`, `vite.config.*`, `webpack.config.*`, `tsconfig.json`, `.eslintrc*`), existing `docs/` / `README.md`, `src/api/` or `src/services/`, and any existing `.agent/skills/` or `skills/` conventions.
2. **Identify Gaps & Conflicts (`差距与冲突盘点`)**:
   - Summarize what was found across the 5 dimensions (Real Data, App Linkage, Offline Dependencies, Cockpit SDK/Code Standards, Coordinate/GIS source).
   - List any missing specifications (e.g., private npm/CDN URL, auth header name, video/dispatch jump protocol) and ask the user concise targeted questions to fill them.
3. **Propose & Confirm the Fusion Plan (`融合方案确认`)**:
   - Present a brief mapping table showing what stays from `cockpit-3d-generator` (visual presets, 3D lighting/materials, HUD density rules, offline GeoJSON) vs. what adapts to the intranet (Vue/React wrapper, internal SDK, private dependency mirror, real data adapters, linkage hooks).
4. **Generate Fused Local Skill Profile (`写入融合配置`)**:
   - Create `references/intranet-local-profile.md` inside the installed skill directory recording the verified intranet endpoints, dependency sources, SDK wrappers, coding standards, and linkage contracts.
   - Update `SKILL.md` to reference `references/intranet-local-profile.md` as a mandatory pre-flight load, and adjust `scripts/audit_cockpit.py` (or add a project lint check) to flag any leftover public CDN URLs (`https://cdn.`, `cdnjs.`, `jsdelivr`, `aliyun.com`).
5. **Verify Offline & Build Compliance (`离线合规验收`)**:
   - Confirm zero external internet requests, clean build/lint pass under host standards, and full visual/interactive fidelity before declaring the skill ready for use.
