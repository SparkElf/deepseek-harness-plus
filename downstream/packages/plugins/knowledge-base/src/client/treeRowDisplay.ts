/**
 * 知识树行的显示层：把内部路径涂成读者的语言，并藏起不属于读者的结构行。
 *
 * 借来的 explorer（dsh-better-sidebar）没有行标签钩子：它按磁盘名渲染每一行，
 * 折叠链（VSCode compact folders）把 `personal/local` 印成一行。于是桶名、个人版
 * 的属主段、权威根目录名都会裸露给读者。本模块是唯一的显示层 owner：
 *
 * - 纯规则 {@link treeRowDisplayOf}：由行的树相对路径与 explorer 印出的链名，
 *   决定该行印什么、是否隐藏。不碰 DOM，可在 Node 里直接断言。
 * - DOM 涂刷 {@link paintTreeRows}：按 explorer 的行合同（`title` 是行路径、
 *   名字在 `explorerName` span）把规则落到已渲染的行上，供 MutationObserver 复涂。
 *
 * 隐藏只发生在显示层：属主段若用 exclude 排除，其下的文档会一并从树上消失，
 * 所以属主行只能涂掉（display:none），路径与写入合同保持原样。
 *
 * 个人版（`personalEdition`）更进一步：树只属于一个操作者，根行、全局/部门桶、
 * 属主段都不该出现。显示层把 `personal/<caller>` 的子级提升为顶格行（重涂缩进），
 * 其余路径整行隐藏。行的 `title` 与一切写入/预览合同仍是权威路径，只有显示变了。
 *
 * @module @sparkelf/dsh-knowledge-base/client/treeRowDisplay
 */

import { folderLabelOf } from './departmentFolders.ts'

/** 一行可用的全部译文与隐藏输入；文案本身由 locale 字典拥有，这里只接收。 */
export interface TreeRowCopy {
  /** 根行（树相对路径 ''）印的名字；undefined 时根行保持磁盘名。 */
  rootLabel: string | undefined
  /** 目的地选择器自绘根行：此时 explorer 的根行整行隐藏。 */
  hideRoot: boolean
  /** 三个桶的受众名，键为树相对路径（global/department/personal）。 */
  bucketLabels: Readonly<Record<string, string>> | undefined
  /** 读者自己部门链的译名，键为 department/<code> 及更深层。 */
  chainLabels: ReadonlyMap<string, string> | undefined
  /**
   * 个人版属主段的树相对路径（`personal/<callerId>`）。
   *
   * 团队版的视图合成已经去掉属主段，个人版没有视图合成，显示层补上同一合同：
   * 折叠时整行印桶名，展开后属主行隐藏，文档直接挂在「个人」之下。
   */
  ownerRelPath: string | undefined
  /**
   * 个人版口径：树顶格就是属主段的子级。
   *
   * true 时根行与 {@link ownerRelPath} 之外的一切行隐藏，属主子级重涂缩进到顶格；
   * 团队版恒 false，保持 全局/部门/个人 三桶结构。需要 ownerRelPath 同时在场，
   * 否则（caller 尚未解析）退回团队规则，树暂时显示结构而不是空白。
   */
  personalEdition: boolean
}

/** 一行的显示决定：印什么（undefined 表示保持 explorer 原名）、是否整行隐藏。 */
export interface TreeRowDisplay {
  label: string | undefined
  hidden: boolean
  /**
   * 顶格化后的缩进深度（仅个人版）：0 = 属主的直接子级。
   * undefined 表示不改 explorer 自己涂的缩进（团队版，或隐藏行）。
   */
  depth: number | undefined
}

/**
 * 决定一行印什么、是否隐藏。
 *
 * 关键前置：`printedName` 必须是 explorer 自己印的链名（折叠链以 '/' 连接），
 * 不能是已经涂过的译文——链长由它数出来，再取 `relPath` 的同长度后缀作为链路径。
 * 逐段翻译：桶段印受众名、部门链段印部门名、属主段丢弃；其余段保持磁盘名。
 * 全链都被丢弃（展开后的属主行）时整行隐藏，而不是印一个空名字。
 *
 * @param relPath - 行路径相对知识根；'' 是根行。
 * @param printedName - explorer 印出的链名原文。
 * @param copy - 译文与隐藏输入。
 * @returns 该行的显示决定。
 */
export function treeRowDisplayOf(relPath: string, printedName: string, copy: TreeRowCopy): TreeRowDisplay {
  if (relPath === '') {
    const hidden = copy.hideRoot || (copy.personalEdition && copy.ownerRelPath !== undefined)
    return { label: hidden ? undefined : copy.rootLabel, hidden, depth: undefined }
  }
  const segments = relPath.split('/')
  const chainLength = Math.min(printedName.split('/').length, segments.length)
  const chainStart = segments.length - chainLength
  if (copy.personalEdition && copy.ownerRelPath !== undefined) {
    return personalRowDisplay(segments, chainStart, copy.ownerRelPath)
  }
  const labels: string[] = []
  for (let index = chainStart; index < segments.length; index += 1) {
    const path = segments.slice(0, index + 1).join('/')
    if (path === copy.ownerRelPath) continue
    labels.push(folderLabelOf(path, copy.bucketLabels, copy.chainLabels) ?? segments[index])
  }
  if (labels.length === 0) return { label: undefined, hidden: true, depth: undefined }
  return { label: labels.join('/'), hidden: false, depth: undefined }
}

/**
 * 个人版的一行：只留属主段之下的内容，其余整行隐藏。
 *
 * 链段逐个判定：属主前缀（`personal`、`personal/<caller>`）丢弃；属主之下的段
 * 保留磁盘名；任何落在属主之外的段（global/department、别的属主、根级散文件）
 * 让整行隐藏——只丢段会把 `global/制度` 印成顶格的「制度」，那是别人的文档。
 * 折叠链可以跨越属主边界（`personal/local/个人记忆图谱`）：丢弃前缀后剩下的段
 * 照常印，缩进按第一个保留段算，链的子级因此仍挂在它下面。
 *
 * @param segments - 行路径（链尾）的全部段。
 * @param chainStart - 折叠链首段在 segments 里的下标。
 * @param ownerRelPath - 属主段路径（`personal/<callerId>`）。
 * @returns 该行的显示决定；depth 是顶格化后的缩进深度。
 */
function personalRowDisplay(segments: readonly string[], chainStart: number, ownerRelPath: string): TreeRowDisplay {
  const ownerDepth = ownerRelPath.split('/').length
  const labels: string[] = []
  let firstKept = -1
  for (let index = chainStart; index < segments.length; index += 1) {
    const path = segments.slice(0, index + 1).join('/')
    if (path === ownerRelPath || ownerRelPath.startsWith(path + '/')) continue
    if (!path.startsWith(ownerRelPath + '/')) return { label: undefined, hidden: true, depth: undefined }
    if (firstKept < 0) firstKept = index
    labels.push(segments[index]!)
  }
  if (labels.length === 0) return { label: undefined, hidden: true, depth: undefined }
  return { label: labels.join('/'), hidden: false, depth: firstKept - ownerDepth }
}

/**
 * explorer 的行缩进公式（`paddingLeft: depth * 22 + 6`）里的两个常数。
 *
 * 借来的 explorer 没有缩进钩子，顶格化只能按同一公式重涂 inline padding。
 * 数值漂移由 tests/tree-row-display.spec.ts 对照 explorer 源码检查。
 */
const INDENT_STEP_PX = 22
const INDENT_BASE_PX = 6

/** 按 explorer 的公式把顶格深度涂成 inline 缩进；值相同不写，避免观察自激。 */
function paintIndent(row: HTMLElement, depth: number): void {
  const wanted = `${String(depth * INDENT_STEP_PX + INDENT_BASE_PX)}px`
  if (row.style.paddingLeft !== wanted) row.style.paddingLeft = wanted
}

/**
 * 个人版里没有 `title` 的行：加载中/错误提示、行内新建与重命名编辑器。
 *
 * 它们不带路径，缩进却属于某个层级。层级由 DOM 结构读出：链目录的子级与目录行
 * 同在一个包裹 div 里，目录行（带 title）恒为首个带 title 的子元素；根级则直接
 * 挂在 body 下，body 里有 title 恰为知识根的行（RootRow）。属主之外的层级（含
 * 根级）整行隐藏，与同级的有名字行同一口径；属主之下的层级按子级深度重涂缩进。
 */
function paintUntitledRow(row: HTMLElement, base: string, ownerRelPath: string): void {
  const parent = row.parentElement
  if (parent === null) return
  let firstTitled: Element | undefined
  let rootLevel = false
  for (const child of parent.children) {
    const title = child.getAttribute('title')
    if (title === null || title === '') continue
    firstTitled ??= child
    if (title.split(' \u2014 ')[0] === base) { rootLevel = true; break }
  }
  let levelRel: string | undefined
  if (rootLevel) levelRel = ''
  else if (firstTitled !== undefined) {
    const absolute = (firstTitled.getAttribute('title') ?? '').split(' \u2014 ')[0]
    levelRel = absolute === base ? '' : absolute.startsWith(base + '/') ? absolute.slice(base.length + 1) : undefined
  }
  if (levelRel === undefined) return
  if (levelRel !== ownerRelPath && !levelRel.startsWith(ownerRelPath + '/')) {
    row.style.display = 'none'
    return
  }
  row.style.display = ''
  paintIndent(row, levelRel === ownerRelPath ? 0 : levelRel.split('/').length - ownerRelPath.split('/').length)
}

/** 每行上一次涂刷的原文与译文：React 重渲染把名字重置回原文时据此恢复链长。 */
const painted = new WeakMap<Element, { raw: string; label: string | undefined }>()

/**
 * 把显示决定涂到 explorer 已渲染的行上；可重复调用（Observer 每次复涂）。
 *
 * 行合同与 KnowledgeFileTree 的其余 DOM 读取一致：`title` 是行路径（坏链带
 * ' — ' 后缀），名字在 class 含 `explorerName` 的 span。译文与原文相同不写 DOM，
 * 避免 childList 观察自激；隐藏用 inline display，不改动 explorer 的行结构。
 * 目录/文件行带 `role="button"`，而 explorer 的根行（RootRow）只有 explorerRow
 * class、没有 role——选择器必须两者都收，否则根行永远印磁盘名（`actual`）。
 *
 * @param host - 包裹 explorer 的容器元素。
 * @param options - 知识根绝对路径与该行集共用的译文输入。
 */
export function paintTreeRows(host: Element, options: { root: string; copy: TreeRowCopy }): void {
  const { root, copy } = options
  const base = root.endsWith('/') ? root.slice(0, -1) : root
  const personalOwner = copy.personalEdition ? copy.ownerRelPath : undefined
  for (const row of host.querySelectorAll('[role="button"], [class*="explorerRow"]')) {
    const title = row.getAttribute('title')
    if (title === null || title === '') {
      if (personalOwner !== undefined) paintUntitledRow(row as HTMLElement, base, personalOwner)
      continue
    }
    const absolute = title.split(' \u2014 ')[0]
    const relPath = absolute === base ? '' : absolute.startsWith(base + '/') ? absolute.slice(base.length + 1) : undefined
    if (relPath === undefined) continue
    const name = row.querySelector('[class*="explorerName"]')
    if (name === null) continue
    const text = name.textContent ?? ''
    const previous = painted.get(row)
    // 当前文本等于上次译文 => React 未重置，原文仍取缓存；否则当前文本就是原文。
    const raw = previous !== undefined && previous.label !== undefined && text === previous.label ? previous.raw : text
    const display = treeRowDisplayOf(relPath, raw, copy)
    painted.set(row, { raw, label: display.label })
    const element = row as HTMLElement
    if (display.hidden) {
      element.style.display = 'none'
      continue
    }
    element.style.display = ''
    if (display.label !== undefined && text !== display.label) name.textContent = display.label
    if (display.depth !== undefined) paintIndent(element, display.depth)
  }
}