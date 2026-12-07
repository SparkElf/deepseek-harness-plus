# @sparkelf/dsh-workbench-vault

[English](README.md) | 中文

Workbench 插件共享的 Host-only 加密凭据存储。浏览器与模型工具面可以经其归属插件设置、替换、测试或删除凭据，但永远拿不到解密值。记录按命名空间隔离，用独立的 owner-only 密钥以 AES-256-GCM 加密。
