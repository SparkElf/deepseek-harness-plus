# 手动 patch：reveal 不得等待 Explorer 退出

[English](README.md) | 中文

## 为什么是手动

`@deepseek-ai/dsh-native-command` 随部署从源码构建的运行时树交付，profile 的 patch set 够不到那棵树。本 patch 应用于所服务 release 的已构建 `lib/index.js`。

## 症状

选择「在文件管理器中显示」使卡片永远停在 *正在文件管理器中显示…*。没有错误到达客户端，因为根本没有结果到达。

## 原因

`runExplorer` 等待 `execFile`，它在子进程**退出**时兑现。Explorer 把请求交给已在运行的桌面进程，且在 WSL 下不退出。本机实测：`execFile('explorer.exe', ['/select,', 'C:\\Users'])` 8 秒后仍在运行，可复现；`Start-Process` 与 detached `spawn` 毫秒级返回。

## 应用

从 release 树：

```sh
cd <release>/packages/util/native-command
git apply /path/to/native-command-reveal.patch
```

之后重启服务；模块在启动时加载。

## 它改变什么

`runExplorer` 以 detached 方式 spawn Explorer，并在 `spawn` 事件时兑现，因此请求在 argv 交接后即完成。真正的启动失败仍经 spawn `error` 事件浮现，那是调用方唯一能据以行动的结果。

## 何时退役

上游 `runExplorer` 不再等待 Explorer 退出时——本模块驱动的每个 GUI 启动器都有同一属性，因此修复属于那里而非这里。
