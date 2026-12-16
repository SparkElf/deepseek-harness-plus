# @sparkelf/dsh-dataops-integration

[English](README.md) | 中文

`@sparkelf/dsh-dataops-integration` 是 SparkElf 维护的 DeepSeek Harness 直接连接 DataOps 插件，面向用户直接打开并自行维护 `DSH_HOME` 的 standalone 形态。一个 owner package 同时包含 Host 授权 routes、Web Settings、credential 生命周期和 generic MCP client 组合；DSH core 不包含 DataOps 身份、endpoint 或授权逻辑。

当前branch是发布候选源码，本文不声明已发布npm版本或生产pin。正式发布状态以仓库CI、打包产物和实际npm publication为准。

### 用户路径

安装package后，DSH Settings出现DataOps页面。用户点击“连接DataOps”，在DataOps原生页面完成登录、MFA和明确账号选择，批准后回到DSH并看到已绑定账号。一次delegated access token在其DataOps `AuthSession`有效期间持续工作，不做后台refresh、周期轮换或周期remount。

standalone `DSH_HOME`的可写`target_ref`在一次连接期间绑定所选owner；“重新授权”快速更新同一owner的access credential，不重复选择账号，并且只在该次用户操作后重挂一次DataOps MCP child。退出登录、session过期或撤销、账号停用和权限变更由DataOps现有管理机制即时执行。

Disconnect先让DataOps撤销当前delegated access token并释放standalone owner；成功后再卸载DataOps工具、清除本地access credential并生成新的target。下次连接可以重新选择DataOps账号。管理员注入的只读target不重建，其账号仍由部署方指定。

### 配置

Bundle默认使用DataOps本地origin `http://127.0.0.1:3000`、MCP namespace `dataops`、access credential `DATAOPS_MCP_TOKEN`和target credential `DATAOPS_DSH_TARGET`。生产或其他内网部署在profile patch中替换`baseUrl`：

```yaml
- id: dataops-integration
  config:
    baseUrl: http://dataops.internal.example
```

可信内网HTTP是默认合同。外网部署显式使用HTTPS；DSH对外发布时还必须显式配置同协议的`callbackOrigin`，并在DataOps `AUTH_DSH_REDIRECT_ORIGINS`登记。HTTPS不回落到HTTP。DSH origin的访问控制由部署网络或入口代理拥有，plugin不以TCP peer必须是loopback来破坏已声明的非loopback部署。

DataOps托管容器不安装本package；托管模式使用DataOps-owned Unix broker，DSH进程不持有delegated token，Settings也没有独立连接控件。

### Model Experience

**Prompt impact:** package本身不增加system prompt文本。授权成功后，generic MCP client向模型注册DataOps提供的八个工具schema；package不改写工具名、参数或结果。

**Token impact:** token使用量只来自DataOps MCP工具schema和实际tool result。access credential、target owner、user ID和权限字段不进入模型上下文或tool arguments。

**KV-cache impact:** DataOps工具挂载或卸载会改变后续请求的tool-schema前缀；一个有效AuthSession内没有周期性卸载或重挂，因此不会制造后台cache抖动。

### 组合与分发

- Cordis plugin：`@sparkelf/dsh-dataops-integration`
- npm publication：计划发布为SparkElf package
- source owner：`SparkElf/dsh-plugins-plus`
- default composition：安装bundle后挂载；Plus默认profile不内置DataOps-specific源码
- upstream dependency：只使用已发布的DSH credential、Web route、Settings slot和generic MCP client扩展点

### 已知限制与后续工作

绑定owner的DataOps `AuthSession`结束后，用户在Settings重新连接；package不在后台延长DataOps session。切换账号通过显式Disconnect后重新Connect完成，不允许在仍连接时静默换号。完整八工具取数、chart和analysis的用户验收由真实DataOps与DSH Playwright路径统一完成。
