/**
 * Skill center dictionaries. Keys are typed so the panel and the sidebar entry
 * cannot reference a string that does not exist in both languages.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/locales
 */

/** Every string this plugin renders. */
export interface SkillCenterLocale {
  'panel': string
  'subtitle': string
  'tab.label': string
  'tab.builtin': string
  'tab.personal': string
  'tab.plaza': string
  'search.placeholder': string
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
  'detail.sourceBundled': string
  'detail.sourceUser': string
  'detail.sourceProject': string
  'detail.sourceRepository': string
  'detail.sourceCustom': string
  'detail.sourceRuntime': string
  'group.pathUserDsh': string
  'group.pathUserAgents': string
  'group.pathProjectDsh': string
  'group.pathProjectAgents': string
  'group.pathCustom': string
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
  'delete.title': string
  'delete.pending': string
  'delete.failed': string
  'delete.builtinBlocked': string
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
  'market.title': string
  'market.empty': string
  'market.failed': string
  'market.retry': string
  'market.install': string
  'market.installed': string
  'market.installFailed': string
  'market.confirmTitle': string
  'market.confirm': string
  'market.riskWarning': string
  'market.riskSuspicious': string
  'market.overwriteHint': string
  'market.source': string
  'market.origin': string
  'market.installs': string
  'market.publishable': string
  'market.readOnly': string
  'market.source.clawhub': string
  'market.source.lobehub': string
  'market.source.skills-sh': string
  'market.sourceOk': string
  'market.sourceStale': string
  'market.sourceError': string
  'market.needsAuth': string
  'market.sourceRateLimited': string
  'market.sort.label': string
  'market.sort.installs': string
  'market.sort.name': string
  'market.sort.updated': string
  'market.sort.missing': string
  'filter.all': string
  'filter.label': string
  'group.viewAll': string
  'group.viewLess': string
  'pager.label': string
  'pager.prev': string
  'pager.next': string
  'pager.page': string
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
  'detail.back': string
  'detail.info': string
  'detail.retry': string
  'detail.copy': string
  'detail.copied': string
  'detail.codeBlock': string
  'detail.wrap': string
  'detail.unwrap': string
  'detail.footnotes': string
  'detail.enable': string
  'detail.disable': string
  'detail.fileTree': string
  'detail.fileTreeLabel': string
  'detail.filesLoading': string
  'detail.filesError': string
  'detail.fileBinary': string
  'detail.fileTruncated': string
  'detail.treeTruncated': string
  'detail.preview': string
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
  'panel': '技能',
  'subtitle': '浏览和管理模型可用的技能',
  'tab.label': '技能分类',
  'tab.builtin': '内置',
  'tab.personal': '个人',
  'tab.plaza': '技能广场',
  'search.placeholder': '搜索技能…',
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
  'detail.sourceBundled': '系统内置',
  'detail.sourceUser': '个人',
  'detail.sourceProject': '项目',
  'detail.sourceRepository': '仓库',
  'detail.sourceCustom': '自定义',
  'detail.sourceRuntime': '运行时',
  'group.pathUserDsh': '~/.dsh/skills',
  'group.pathUserAgents': '~/.agents/skills',
  'group.pathProjectDsh': '<工作区>/.dsh/skills',
  'group.pathProjectAgents': '<工作区>/.agents/skills',
  'group.pathCustom': 'customSkillDirs',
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
  'delete.confirm': '确定删除「{name}」？删除后可从 .trash 恢复。',
  'delete.title': '删除技能',
  'delete.pending': '正在删除…',
  'delete.failed': '删除失败',
  'delete.builtinBlocked': '内置技能不可删除',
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
  'market.title': '公开技能市场',
  'market.empty': '没有匹配的技能。',
  'market.failed': '市场加载失败，请重试。',
  'market.retry': '重试',
  'market.install': '安装',
  'market.installed': '已安装到用户技能目录。',
  'market.installFailed': '安装未完成，请重试。',
  'market.confirmTitle': '安装公开技能',
  'market.confirm': '确认安装',
  'market.riskWarning': '第三方公开内容，未经本工作区审核；安装前请确认来源可信。',
  'market.riskSuspicious': '来源标记该技能可疑，请谨慎。',
  'market.overwriteHint': '同名本地技能将被覆盖。',
  'market.source': '来源',
  'market.origin': '出处',
  'market.installs': '安装量',
  'market.publishable': '可发布',
  'market.readOnly': '只读',
  'market.source.clawhub': 'ClawHub',
  'market.source.lobehub': 'LobeHub',
  'market.source.skills-sh': 'skills.sh',
  'market.sourceOk': '正常',
  'market.sourceStale': '展示缓存',
  'market.sourceError': '暂不可达',
  'market.needsAuth': '未配置 Vercel OIDC token，未启用',
  'market.sourceRateLimited': '限流退避中',
  'market.sort.label': '排序',
  'market.sort.installs': '安装量最多',
  'market.sort.name': '名称 A-Z',
  'market.sort.updated': '最近更新',
  'market.sort.missing': '{n} 条缺少该排序数据，已排在末位',
  'filter.all': '全部',
  'filter.label': '按分类筛选',
  'group.viewAll': '查看全部',
  'group.viewLess': '收起',
  'pager.label': '分页',
  'pager.prev': '上一页',
  'pager.next': '下一页',
  'pager.page': '第 {n} 页',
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
  'detail.back': '返回',
  'detail.info': '信息',
  'detail.retry': '重试',
  'detail.copy': '复制',
  'detail.copied': '已复制',
  'detail.codeBlock': '代码块',
  'detail.wrap': '自动换行',
  'detail.unwrap': '取消换行',
  'detail.footnotes': '脚注',
  'detail.enable': '启用技能',
  'detail.disable': '停用技能',
  'detail.fileTree': '文件树',
  'detail.fileTreeLabel': '技能包文件',
  'detail.filesLoading': '正在读取文件列表…',
  'detail.filesError': '文件列表读取失败',
  'detail.fileBinary': '二进制文件，无法预览',
  'detail.fileTruncated': '文件过大，仅显示前 256 KB',
  'detail.treeTruncated': '文件过多，仅显示部分',
  'detail.preview': '文件预览',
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
  'panel': 'Skills',
  'subtitle': 'Browse and manage the skills available to the model',
  'tab.label': 'Skill sections',
  'tab.builtin': 'Built-in',
  'tab.personal': 'Personal',
  'tab.plaza': 'Skill plaza',
  'search.placeholder': 'Search skills…',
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
  'detail.sourceBundled': 'Bundled',
  'detail.sourceUser': 'Personal',
  'detail.sourceProject': 'Project',
  'detail.sourceRepository': 'Repository',
  'detail.sourceCustom': 'Custom',
  'detail.sourceRuntime': 'Runtime',
  'group.pathUserDsh': '~/.dsh/skills',
  'group.pathUserAgents': '~/.agents/skills',
  'group.pathProjectDsh': '<workspace>/.dsh/skills',
  'group.pathProjectAgents': '<workspace>/.agents/skills',
  'group.pathCustom': 'customSkillDirs',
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
  'delete.confirm': 'Delete "{name}"? It moves into .trash, where it can be restored.',
  'delete.title': 'Delete skill',
  'delete.pending': 'Deleting…',
  'delete.failed': 'Delete failed',
  'delete.builtinBlocked': 'Built-in skills cannot be deleted',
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
  'market.title': 'Public skill markets',
  'market.empty': 'No matching skills.',
  'market.failed': 'The market could not be loaded. Try again.',
  'market.retry': 'Try again',
  'market.install': 'Install',
  'market.installed': 'Installed into your user skill root.',
  'market.installFailed': 'The install could not be completed. Try again.',
  'market.confirmTitle': 'Install public skill',
  'market.confirm': 'Confirm install',
  'market.riskWarning': 'Third-party public content, not reviewed by this workspace; verify the source before installing.',
  'market.riskSuspicious': 'The source flags this skill as suspicious; proceed with caution.',
  'market.overwriteHint': 'A local skill of the same name will be overwritten.',
  'market.source': 'Source',
  'market.origin': 'Origin',
  'market.installs': 'Installs',
  'market.publishable': 'publishable',
  'market.readOnly': 'read-only',
  'market.source.clawhub': 'ClawHub',
  'market.source.lobehub': 'LobeHub',
  'market.source.skills-sh': 'skills.sh',
  'market.sourceOk': 'OK',
  'market.sourceStale': 'Serving cached rows',
  'market.sourceError': 'Temporarily unreachable',
  'market.needsAuth': 'Not enabled: no Vercel OIDC token configured',
  'market.sourceRateLimited': 'Rate-limited, backing off',
  'market.sort.label': 'Sort by',
  'market.sort.installs': 'Most installed',
  'market.sort.name': 'Name A-Z',
  'market.sort.updated': 'Recently updated',
  'market.sort.missing': '{n} entries lack this sort field and are listed last',
  'filter.all': 'All',
  'filter.label': 'Filter by category',
  'group.viewAll': 'View all',
  'group.viewLess': 'Show less',
  'pager.label': 'Pagination',
  'pager.prev': 'Previous page',
  'pager.next': 'Next page',
  'pager.page': 'Page {n}',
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
  'detail.back': 'Back',
  'detail.info': 'Information',
  'detail.retry': 'Retry',
  'detail.copy': 'Copy',
  'detail.copied': 'Copied',
  'detail.codeBlock': 'Code block',
  'detail.wrap': 'Wrap',
  'detail.unwrap': 'Unwrap',
  'detail.footnotes': 'Footnotes',
  'detail.enable': 'Enable skill',
  'detail.disable': 'Disable skill',
  'detail.fileTree': 'File Tree',
  'detail.fileTreeLabel': 'Skill package files',
  'detail.filesLoading': 'Reading the file list…',
  'detail.filesError': 'The file list could not be read',
  'detail.fileBinary': 'Binary file; no preview',
  'detail.fileTruncated': 'File is large; showing the first 256 KB',
  'detail.treeTruncated': 'Too many files; showing a partial list',
  'detail.preview': 'File preview',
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
