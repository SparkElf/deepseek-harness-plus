# Agent Note: CI bump-only 跳过正对照演示记录

Status: implemented

[English](2026-12-12-ci-bump-only-skip-demo.md) | 中文

## 问题

bump-only 跳过过滤器需要一个 hosted 正对照：改动集仅 notes 的 pull request 必须显示契约套件、declarations 链与两个 pack 作业被跳过，而 Dependency layout 照跑。

## 决策

本 scratch pull request 在 feature 分支之上只携带本 note triplet，故其对 feature base 的 diff 仅 notes，不经 label 即走路径白名单。观察到跳过后即关闭不合并；证据由引入 PR 记录。

## 曾考虑的替代

**从 master 切 notes-only 分支。** 否决：pull_request 事件跑 head 分支的 workflow 定义，master 尚未携带过滤器，全 job 照跑。

## 后果

hosted 运行端到端演示跳过路径；本 note 永不落 master。
