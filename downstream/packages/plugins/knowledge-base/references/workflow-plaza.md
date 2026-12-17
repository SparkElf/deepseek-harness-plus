# Workflow Plaza 工具参考

读取本参考后，以下 7 个 `workflow_*` 模型工具会在下一步解锁并出现在工具列表中；未读取前它们默认隐藏。

## 浏览与发布

- `workflow_list(scope?, status?)`：列出工作流广场条目（内置 + 已批准 + 本人待审）；scope 为 `mine | department | all`（默认由服务端决定），status 为 `pending | approved | rejected`。
- `workflow_publish(...)`：把当前会话里的工作流发布到广场。记录初始为 `pending`，管理员审核通过后才公开；只在用户明确要求发布/分享时使用。需要提供标题、描述、长期指令，可选 cronHint、分类、可见范围（`global | department | private`，global 仅管理员）。
- `workflow_update(id, ...)`：原地更新自己拥有或管理员管理的工作流；需要 `authorization.confirmed`，修改后重新进入待审。
- `workflow_unpublish(id, authorization)`：下线工作流（作者或管理员）；需要 `authorization.confirmed`。

## 审核

- `workflow_review_list(status?, scope?, departmentCode?)`：列出待审/已审工作流；全局管理员看全部，部门管理员只看本部门范围。
- `workflow_review_scan(ids)`：对工作流 id 做 AI 风险扫描（提示词注入/凭据/破坏性操作/数据外泄/范围）；审核者专用，不直接决定。
- `workflow_review_decide(ids, decision, note?, authorization)`：批准或拒绝工作流发布；需要审核者范围与 `authorization.confirmed`，部门管理员不能决定本部门之外的条目。

## 纪律

- 写操作与审核决定必须带用户明确确认的 `authorization`；不要代替用户批准。
- 发布前确认用户确实要公开分享，并检查长期指令不包含凭据或内部敏感信息。
