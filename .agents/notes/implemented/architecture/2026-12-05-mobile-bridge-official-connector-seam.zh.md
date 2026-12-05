# Agent Note: 移动桥接接入官方连接器 seam

Status: implemented

[English](2026-12-05-mobile-bridge-official-connector-seam.md) | 中文

## Problem

自建移动网关 `@sparkelf/dsh-mobile-bridge` 的出站 E2EE 中继隧道只通过设置页的远程连接扩展区暴露。官方 Plugins / Connectors 页——其他所有连接器被发现、安装、启用和配置的地方——没有它的行，桥接因此游离在用户已熟悉的连接器 seam 之外。 managed 版的浏览器桥（`@sparkelf/dsh-dataops-managed` 中的 DataOps 网关 companion）保留自己的技能中心连接器表面；该工作流拥有的部署在此只读，本改动无法验证。

## Decision

**移动桥接注册为官方连接器 provider，relay 仍是唯一传输。** Host 半以包名为 key，向官方连接器账号注册表 `ctx.connectorAccounts` 注册移动桥接账号，connect/disconnect 操作调用与设置区相同的隧道动作。账号区、激活提示和徽标通过 `ui-connector-account` 既有的 slot 注册渲染在 bundle 的插件页上；桥接包不新增自己的 client 表面。

**`client-ui-connectors` 按自身发布周期把桥接列为官方连接器。** `CONNECTORS` 条目与 DataOps 连接器完全一致地固定 `installVersion`（0.2.20），品牌图标复制自 bundle 的 `icon.svg`，标题/描述文案覆盖全部八种发布语言。行的状态是 bundle 的安装状态；隧道的实时状态属于 bundle 页上的账号区。

**edition 挂载不变。** 个人版预装该 bundle；团队版/内网团队版维持不预装，行在该版本显示为可安装——与 DataOps 行同一模型。managed 浏览器桥不迁移。

**账号的操作 id 通过向注册表的 branded id 类型 cast 构造。** 已发布的 `dsh-client-ui-connector-account` 包从 `dsh-brand` 导入 `Branded` 却未声明该依赖，其类型经工作区 hoist 解析 `dsh-brand`；从直接声明的另一实例 `dsh-brand` 调用 `brandString` 会违反 brand 约束。cast 构造注册表期望的同一类型，不引入第二个 brand 实例。

## Alternatives considered

**为自建桥接另设平行连接器 tab。** 拒绝：重复官方 seam 的发现、安装、启用和配置流程，留下两处需要保持一致的地方。

**同一改动中把 managed 版浏览器桥迁出技能中心连接器 tab。** 拒绝：managed 包属于 DataOps 工作流，其部署在此只读，迁移无法验证。

**动态的按 edition 连接器行注册表。** 拒绝：静态列表加可安装行已经表达了 edition 拆分，DataOps 行即为先例；注册表会新增只有一个消费者的 seam 表面。

## Consequences

**统一的发现与生命周期表面。** 用户在所有其他连接器所在的地方发现、安装、启用和配置移动桥接；设置区仍是配对二维码、设备和隧道策略的传输 UI。代价是固定的安装版本须随每次桥接发布在 `client-ui-connectors` 中 bump，与 DataOps 行承担相同的维护。

**账号注册表未声明的 `dsh-brand` 导入仍是工作区隐患。** 在已发布包声明该依赖之前，从自己的 `dsh-brand` 实例调用 `brandString` 的注册方会遇到同样的约束失败；cast 仅限于桥接账号本地。
