/**
 * Skill center dictionaries. Keys are typed so the panel and the sidebar entry
 * cannot reference a string that does not exist in both languages.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/locales
 */

/** Every string this plugin renders. */
export interface SkillCenterLocale {
  'panel': string
  'tab.label': string
  'tab.builtin': string
  'tab.personal': string
  'tab.plaza': string
  'tab.connectors': string
  'search.placeholder': string
  'search.connectorPlaceholder': string
  'search.noMatches': string
  'search.clear': string
  'action.refresh': string
  'action.create': string
  'action.delete': string
  'action.showDetail': string
  'action.close': string
  'translate.label': string
  'detail.whenToUse': string
  'detail.source': string
  'detail.provider': string
  'detail.path': string
  'detail.content': string
  'action.cancel': string
  'action.confirm': string
  'state.loading': string
  'state.empty': string
  'state.failed': string
  'content.loading': string
  'content.failed': string
  'skill.enabled': string
  'skill.disabled': string
  'skill.modelInvocable': string
  'skill.userInvocable': string
  'skill.linked': string
  'create.title': string
  'create.name': string
  'create.description': string
  'create.whenToUse': string
  'create.content': string
  'create.root': string
  'create.rootUser': string
  'create.rootProject': string
  'delete.confirm': string
  'plaza.statusLocal': string
  'plaza.statusPending': string
  'plaza.statusApproved': string
  'plaza.statusRejected': string
  'plaza.sharedTag': string
  'plaza.share': string
  'plaza.resubmit': string
  'plaza.unshare': string
  'plaza.unavailable': string
  'plaza.failed': string
  'plaza.dialogTitle': string
  'plaza.tags': string
  'plaza.tagsPlaceholder': string
  'plaza.instruction': string
  'plaza.submit': string
  'plaza.unshareConfirm': string
  'plaza.reason': string
  'plaza.contentLoading': string
  'plaza.visibility': string
  'plaza.visibilityGlobal': string
  'plaza.visibilityDepartment': string
  'plaza.visibilityPrivate': string
  'plaza.department': string
  'plaza.scopeForbidden': string
  'plaza.scopeHintAdmin': string
  'plaza.scopeHintUser': string
  'plaza.sectionFallback': string
  'connector.loading': string
  'connector.failed': string
  'connector.retry': string
  'connector.demo': string
  'connector.demoTag': string
  'connector.enabled': string
  'connector.disabled': string
  'connector.connected': string
  'connector.error': string
  'connector.enable': string
  'connector.disable': string
  'connector.capabilities': string
  'connector.empty': string
  'connector.noMatches': string
  'connector.unavailable': string
  'connector.busy': string
  'connector.back': string
  'connector.connect': string
  'connector.disconnect': string
  'connector.info': string
  'connector.developer': string
  'connector.integrator': string
  'connector.category': string
  'connector.website': string
  'connector.groupOther': string
  'filter.all': string
  'filter.label': string
  'group.viewAll': string
  'group.viewLess': string
  'category.ai': string
  'category.coding': string
  'category.git': string
  'category.devops': string
  'category.search': string
  'category.security': string
  'category.data': string
  'category.writing': string
  'category.design': string
  'category.browser': string
  'category.general': string
  'action.more': string
  'detail.installed': string
  'detail.category': string
  'github.hint': string
  'github.add': string
  'github.adding': string
  'github.added': string
  'github.failed': string
  'github.installedCount': string
  'mobile.back': string
  'mobile.filter': string
  'mobile.tabbar': string
}

/** Locale keys, for callers that resolve them dynamically. */
export type SkillCenterLocaleKey = keyof SkillCenterLocale

/** Simplified Chinese dictionary. */
export const zh: SkillCenterLocale = {
  'panel': '技能中心',
  'tab.label': '技能分类',
  'tab.builtin': '内置',
  'tab.personal': '个人',
  'tab.plaza': '技能广场',
  'tab.connectors': '连接器',
  'search.placeholder': '搜索技能…',
  'search.connectorPlaceholder': '搜索连接器…',
  'search.noMatches': '无匹配技能',
  'search.clear': '清空搜索',
  'action.refresh': '刷新',
  'action.create': '新建技能',
  'action.delete': '删除',
  'action.showDetail': '详情',
  'action.close': '关闭',
  'translate.label': '中文翻译',
  'detail.whenToUse': '何时使用',
  'detail.source': '来源',
  'detail.provider': '提供方',
  'detail.path': '位置',
  'detail.content': '技能内容',
  'action.cancel': '取消',
  'action.confirm': '确定',
  'state.loading': '正在加载技能…',
  'state.empty': '该分组暂无技能',
  'state.failed': '技能列表加载失败',
  'content.loading': '正在读取技能正文…',
  'content.failed': '技能正文加载失败',
  'skill.enabled': '已启用',
  'skill.disabled': '已停用',
  'skill.modelInvocable': '模型可调用',
  'skill.userInvocable': '用户可调用',
  'skill.linked': '符号链接（不可删除）',
  'create.title': '新建技能',
  'create.name': '名称（小写连字符）',
  'create.description': '描述',
  'create.whenToUse': '何时使用（可选）',
  'create.content': '正文（可选）',
  'create.root': '位置',
  'create.rootUser': '用户级',
  'create.rootProject': '项目级',
  'delete.confirm': '删除后可从 .trash 恢复。确定删除？',
  'plaza.statusLocal': '未共享',
  'plaza.statusPending': '待审核',
  'plaza.statusApproved': '已上架',
  'plaza.statusRejected': '已驳回',
  'plaza.sharedTag': '已共享',
  'plaza.share': '上架',
  'plaza.resubmit': '重新提交',
  'plaza.unshare': '取消共享',
  'plaza.unavailable': '共享服务未就绪，暂时无法上架',
  'plaza.failed': '共享操作失败',
  'plaza.dialogTitle': '上架到技能广场',
  'plaza.tags': '标签',
  'plaza.tagsPlaceholder': '用逗号分隔，例如：数据,SQL',
  'plaza.instruction': '技能内容',
  'plaza.submit': '提交审核',
  'plaza.unshareConfirm': '确定取消共享？',
  'plaza.reason': '审核意见',
  'plaza.contentLoading': '正在读取技能内容…',
  'plaza.visibility': '可见范围',
  'plaza.visibilityGlobal': '全局（所有人可见）',
  'plaza.visibilityDepartment': '部门专属',
  'plaza.visibilityPrivate': '私有（仅自己可见）',
  'plaza.department': '部门',
  'plaza.scopeForbidden': '无权选择该范围，请改用部门专属或私有',
  'plaza.scopeHintAdmin': '超管/管理员可选全局或任意部门',
  'plaza.scopeHintUser': '普通用户/部门管理员只能选本部门或私有',
  'plaza.sectionFallback': '技能广场服务未就绪，暂时无法浏览',
  'connector.loading': '正在加载连接器…',
  'connector.failed': '连接器加载失败',
  'connector.retry': '重试',
  'connector.demo': '当前显示示例连接器，后端接入后自动替换',
  'connector.demoTag': '示例',
  'connector.enabled': '已启用',
  'connector.disabled': '未启用',
  'connector.connected': '已连接',
  'connector.error': '连接异常',
  'connector.enable': '启用',
  'connector.disable': '停用',
  'connector.capabilities': '能力',
  'connector.empty': '暂无连接器',
  'connector.noMatches': '无匹配连接器',
  'connector.unavailable': '暂不可用',
  'connector.busy': '处理中…',
  'connector.back': '返回',
  'connector.connect': '连接',
  'connector.disconnect': '断开',
  'connector.info': '信息',
  'connector.developer': '开发者',
  'connector.integrator': '集成方',
  'connector.category': '分类',
  'connector.website': '网站',
  'connector.groupOther': '其他',
  'filter.all': '全部',
  'filter.label': '按分类筛选',
  'group.viewAll': '查看全部',
  'group.viewLess': '收起',
  'category.ai': 'AI',
  'category.coding': '编程',
  'category.git': 'Git',
  'category.devops': '运维部署',
  'category.search': '检索研究',
  'category.security': '安全权限',
  'category.data': '数据表格',
  'category.writing': '文档写作',
  'category.design': '设计演示',
  'category.browser': '浏览器自动化',
  'category.general': '通用',
  'action.more': '更多操作',
  'detail.installed': '已安装',
  'detail.category': '分类',
  'github.hint': '检测到 GitHub 仓库地址，可直接添加其中的技能',
  'github.add': '添加该仓库',
  'github.adding': '正在添加…',
  'github.added': '已添加',
  'github.failed': '添加仓库失败',
  'github.installedCount': '已安装 {n} 个技能',
  'mobile.back': '返回',
  'mobile.filter': '筛选',
  'mobile.tabbar': '技能中心导航',
}

/** English dictionary. */
export const en: SkillCenterLocale = {
  'panel': 'Skill Center',
  'tab.label': 'Skill sections',
  'tab.builtin': 'Built-in',
  'tab.personal': 'Personal',
  'tab.plaza': 'Skill plaza',
  'tab.connectors': 'Connectors',
  'search.placeholder': 'Search skills…',
  'search.connectorPlaceholder': 'Search connectors…',
  'search.noMatches': 'No matching skills',
  'search.clear': 'Clear search',
  'action.refresh': 'Refresh',
  'action.create': 'New skill',
  'action.delete': 'Delete',
  'action.showDetail': 'Details',
  'action.close': 'Close',
  'translate.label': 'Chinese',
  'detail.whenToUse': 'When to use',
  'detail.source': 'Source',
  'detail.provider': 'Provider',
  'detail.path': 'Location',
  'detail.content': 'Skill content',
  'action.cancel': 'Cancel',
  'action.confirm': 'Confirm',
  'state.loading': 'Loading skills…',
  'state.empty': 'No skills in this group',
  'state.failed': 'Could not load the skill list',
  'content.loading': 'Loading the skill content…',
  'content.failed': 'Could not load the skill content',
  'skill.enabled': 'Enabled',
  'skill.disabled': 'Disabled',
  'skill.modelInvocable': 'Model invocable',
  'skill.userInvocable': 'User invocable',
  'skill.linked': 'Symlink (cannot delete)',
  'create.title': 'New skill',
  'create.name': 'Name (lowercase kebab-case)',
  'create.description': 'Description',
  'create.whenToUse': 'When to use (optional)',
  'create.content': 'Body (optional)',
  'create.root': 'Location',
  'create.rootUser': 'User',
  'create.rootProject': 'Project',
  'delete.confirm': 'Deleting moves it into .trash, where it can be restored. Delete?',
  'plaza.statusLocal': 'Local',
  'plaza.statusPending': 'Pending review',
  'plaza.statusApproved': 'Published',
  'plaza.statusRejected': 'Rejected',
  'plaza.sharedTag': 'Shared',
  'plaza.share': 'Publish',
  'plaza.resubmit': 'Resubmit',
  'plaza.unshare': 'Unshare',
  'plaza.unavailable': 'Sharing service is not ready; publishing is disabled',
  'plaza.failed': 'Sharing action failed',
  'plaza.dialogTitle': 'Publish to skill plaza',
  'plaza.tags': 'Tags',
  'plaza.tagsPlaceholder': 'Comma separated, e.g. data, SQL',
  'plaza.instruction': 'Skill content',
  'plaza.submit': 'Submit for review',
  'plaza.unshareConfirm': 'Stop sharing this skill?',
  'plaza.reason': 'Review note',
  'plaza.contentLoading': 'Loading skill content…',
  'plaza.visibility': 'Visibility',
  'plaza.visibilityGlobal': 'Global (everyone)',
  'plaza.visibilityDepartment': 'Department only',
  'plaza.visibilityPrivate': 'Private (only me)',
  'plaza.department': 'Department',
  'plaza.scopeForbidden': 'You cannot use that visibility; pick department or private',
  'plaza.scopeHintAdmin': 'Super admins/admins may publish globally or to any department',
  'plaza.scopeHintUser': 'Users and department admins may publish to their own department or privately',
  'plaza.sectionFallback': 'The skill plaza is not available yet',
  'connector.loading': 'Loading connectors…',
  'connector.failed': 'Could not load connectors',
  'connector.retry': 'Retry',
  'connector.demo': 'Showing demo connectors until the backend supplies the catalogue',
  'connector.demoTag': 'Demo',
  'connector.enabled': 'Enabled',
  'connector.disabled': 'Disabled',
  'connector.connected': 'Connected',
  'connector.error': 'Connection error',
  'connector.enable': 'Enable',
  'connector.disable': 'Disable',
  'connector.capabilities': 'Capabilities',
  'connector.empty': 'No connectors',
  'connector.noMatches': 'No matching connectors',
  'connector.unavailable': 'Unavailable',
  'connector.busy': 'Working…',
  'connector.back': 'Back',
  'connector.connect': 'Connect',
  'connector.disconnect': 'Disconnect',
  'connector.info': 'Information',
  'connector.developer': 'Developer',
  'connector.integrator': 'Integrator',
  'connector.category': 'Category',
  'connector.website': 'Website',
  'connector.groupOther': 'Other',
  'filter.all': 'All',
  'filter.label': 'Filter by category',
  'group.viewAll': 'View all',
  'group.viewLess': 'Show less',
  'category.ai': 'AI',
  'category.coding': 'Coding',
  'category.git': 'Git',
  'category.devops': 'DevOps',
  'category.search': 'Search & Research',
  'category.security': 'Security',
  'category.data': 'Data & Sheets',
  'category.writing': 'Docs & Writing',
  'category.design': 'Design & Slides',
  'category.browser': 'Browser Automation',
  'category.general': 'General',
  'action.more': 'More actions',
  'detail.installed': 'Installed',
  'detail.category': 'Category',
  'github.hint': 'GitHub repository detected; add its skills directly',
  'github.add': 'Add this repository',
  'github.adding': 'Adding…',
  'github.added': 'Added',
  'github.failed': 'Could not add the repository',
  'github.installedCount': 'Installed {n} skills',
  'mobile.back': 'Back',
  'mobile.filter': 'Filter',
  'mobile.tabbar': 'Skill center navigation',
}
