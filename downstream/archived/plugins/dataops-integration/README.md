# @sparkelf/dsh-dataops-integration

English | [中文](README.zh.md)

`@sparkelf/dsh-dataops-integration` is an independent DataOps connection plugin for DeepSeek Harness maintained by SparkElf. One owner package contains the Host authorization routes, Web Settings, credential lifecycle, and generic MCP client composition. DSH core contains no DataOps identity, endpoint, or authorization logic.

The current branch is release-candidate source. This document does not claim an npm publication or production pin; release status is established by repository CI, packaged artifacts, and an actual npm publication.

### User journey

After installation, DSH Settings contains a DataOps page. The user selects Connect DataOps, completes login, MFA, and explicit account selection on the native DataOps page, then returns to DSH and sees the bound account. One delegated access token remains usable while its DataOps `AuthSession` remains active. There is no background refresh, periodic rotation, or periodic remount.

A writable standalone `target_ref` is bound to the selected owner for one connection. Authorize again quickly replaces the same owner's access credential without another account choice and remounts the DataOps MCP child once after that explicit action. Logout, session expiry or revocation, account disablement, and permission changes remain owned by existing DataOps administration.

Disconnect first asks DataOps to revoke the current delegated access token and release the standalone owner. After success it removes the DataOps tools, clears the local access credential, and creates a new target, so the next connection can select a DataOps account again. An administrator-supplied read-only target is not recreated and remains assigned by deployment.

### Configuration

The bundle defaults to the local DataOps origin `http://127.0.0.1:3000`, MCP namespace `dataops`, access credential `DATAOPS_MCP_TOKEN`, and target credential `DATAOPS_DSH_TARGET`. Production and other trusted-LAN deployments replace `baseUrl` in the profile patch:

```yaml
- id: dataops-integration
  config:
    baseUrl: http://dataops.internal.example
```

Trusted-LAN HTTP is the default contract. Internet-facing deployments explicitly use HTTPS. A published DSH origin also sets the same-scheme `callbackOrigin` and registers it in DataOps `AUTH_DSH_REDIRECT_ORIGINS`. HTTPS never falls back to HTTP. Deployment networking or the ingress proxy owns access to the DSH origin; the plugin does not break declared non-loopback deployments by requiring the TCP peer itself to be loopback.

A DataOps-managed container does not install this package. Managed mode uses the DataOps-owned Unix broker, keeps delegated credentials out of the DSH process, and exposes no standalone connection controls.

### Model Experience

**Prompt impact:** the package adds no system-prompt text. Once authorized, the generic MCP client registers the eight tool schemas supplied by DataOps; this package does not rewrite their names, inputs, or results.

**Token impact:** token use comes only from DataOps MCP tool schemas and actual tool results. The access credential, target owner, user ID, and permission fields never enter model context or tool arguments.

**KV-cache impact:** mounting or removing the DataOps tools changes the tool-schema prefix on later requests. There is no periodic removal or remount during an active AuthSession, so the package creates no background cache churn.

### Composition and distribution

- Cordis plugin: `@sparkelf/dsh-dataops-integration`
- npm publication: planned as a SparkElf package
- source owner: `SparkElf/dsh-plugins-plus`
- default composition: mounted by its installed bundle; the Plus default profile does not absorb DataOps-specific source
- upstream dependency: published DSH credential, Web route, Settings slot, and generic MCP client extension points only

### Known Limitations and Deferred Work

When the bound owner's DataOps `AuthSession` ends, the user reconnects from Settings; the package does not extend that session in the background. Account switching requires an explicit Disconnect followed by Connect and never happens silently while connected. The complete eight-tool query, chart, and analysis user acceptance is covered through the real DataOps and DSH Playwright path.
