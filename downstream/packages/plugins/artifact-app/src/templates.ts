/**
 * Cockpit HTML contract, validation and runtime injection.
 *
 * The HTML is untrusted content rendered in an opaque-origin iframe. The plugin
 * never "sanitizes" it; instead it refuses files that cannot be rendered safely
 * (missing SDK markers or external resources) and injects the SDK, ECharts and a
 * small theme reset before the bytes leave the host.
 *
 * @module templates
 */

/** Color scheme a cockpit document renders with; dark is the historical default. */
export type CockpitTheme = 'dark' | 'light'

/** One failed contract check. */
export class TemplateContractError extends Error {
  readonly code = 'TEMPLATE_CONTRACT_MISSING'
  constructor(readonly missing: string[]) {
    super('模板合同不满足：' + missing.join('；'))
    this.name = 'TemplateContractError'
  }
}

/** External-resource patterns the sandbox cannot load. */
const EXTERNAL_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: '外链 script', pattern: /<script[^>]+src\s*=\s*["']\s*(?:https?:)?\/\//iu },
  { label: '外链样式', pattern: /<link[^>]+href\s*=\s*["']\s*(?:https?:)?\/\//iu },
  { label: '外链图片', pattern: /<img[^>]+src\s*=\s*["']\s*(?:https?:)?\/\//iu },
  { label: '外链字体', pattern: /@import\s+url\(\s*["']?\s*(?:https?:)?\/\//iu },
]

/**
 * 托管外部 BI 的 meta 开关：`artifact-app-hosted` content="true" 表示正文是
 * 纯全幅 iframe 嵌入外部系统原生 UI，宿主不得注入任何壳（主题/SDK/顶栏/卡片）。
 */
const HOSTED_META_PATTERN = /<meta(?=[^>]*\bname\s*=\s*["']artifact-app-hosted["'])(?=[^>]*\bcontent\s*=\s*["']true["'])[^>]*>/iu

/** Whether one cockpit document declares itself a hosted external-BI pure embed. */
export function isHostedCockpit(html: string): boolean {
  return HOSTED_META_PATTERN.test(html)
}

/** Optional theme declaration: `<meta name="artifact-app-theme" content="dark|light">`. */
const THEME_META_PATTERN = /<meta(?=[^>]*\bname\s*=\s*["']artifact-app-theme["'])(?=[^>]*\bcontent\s*=\s*["'](dark|light)["'])[^>]*>/iu
/** Fallback theme declaration: the static `<html data-artifact-theme="dark|light">` attribute. */
const HTML_THEME_PATTERN = /<html[^>]*\bdata-artifact-theme\s*=\s*["'](dark|light)["'][^>]*>/iu

/**
 * Resolve the theme a cockpit document declares.
 *
 * The meta tag wins over the html attribute; documents without either stay dark,
 * which keeps every pre-existing cockpit rendering exactly as before.
 * @param html - cockpit document text.
 * @returns the declared theme, defaulting to dark.
 */
export function cockpitDocumentTheme(html: string): CockpitTheme {
  const meta = THEME_META_PATTERN.exec(html)
  if (meta !== null) return meta[1].toLowerCase() as CockpitTheme
  const attribute = HTML_THEME_PATTERN.exec(html)
  if (attribute !== null) return attribute[1].toLowerCase() as CockpitTheme
  return 'dark'
}

/**
 * Validate one cockpit HTML document against the template contract.
 * @param html - document bytes as text.
 * @param maxBytes - configured size ceiling.
 * @throws TemplateContractError when a required marker is missing or an external resource is present.
 * @throws Error when the document is too large.
 */
export function assertCockpitHtml(html: string, maxBytes: number): void {
  const bytes = Buffer.byteLength(html, 'utf8')
  if (bytes > maxBytes) {
    throw new Error('HTML 超过 ' + String(maxBytes) + ' 字节上限（当前 ' + String(bytes) + ' 字节）')
  }
  const missing: string[] = []
  // 托管纯嵌入正文没有 SDK 契约标记：只校验体积与外链资源，忠实透传外部 UI。
  if (!isHostedCockpit(html)) {
    if (!/window\.artifactApp/u.test(html) && !/\bartifactApp\s*\./u.test(html)) missing.push('缺少 window.artifactApp')
    if (!/artifactApp\.ready\s*\(/u.test(html)) missing.push('缺少 artifactApp.ready()')
    if (!/data-slot\s*=\s*["']charts["']/iu.test(html)) missing.push('缺少 data-slot="charts"')
  }
  for (const rule of EXTERNAL_PATTERNS) {
    if (rule.pattern.test(html)) missing.push('禁止' + rule.label)
  }
  if (missing.length > 0) throw new TemplateContractError(missing)
}

/** Keep an inline script from closing its own tag. */
const inlineScript = (source: string): string => source.replace(/<\/script/giu, '<\\/script').replace(/<!--/gu, '<\\!--')

/** Theme reset prepended to every rendered document, one variant per color scheme. */
const THEME_RESETS: Record<CockpitTheme, string> = {
  dark: `<style id="dsh-artifact-app-theme">
:root{color-scheme:dark}
html,body{margin:0;width:100%;height:100%;background:#060a14;color:#e6edf7;font-family:Inter,"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
body{overflow:auto}
::-webkit-scrollbar{width:8px;height:8px}
::-webkit-scrollbar-thumb{background:rgba(120,150,200,.35);border-radius:4px}
</style>`,
  light: `<style id="dsh-artifact-app-theme">
:root{color-scheme:light}
html,body{margin:0;width:100%;height:100%;background:#f5f7fb;color:#1f2937;font-family:Inter,"PingFang SC","Microsoft YaHei",system-ui,sans-serif}
body{overflow:auto}
::-webkit-scrollbar{width:8px;height:8px}
::-webkit-scrollbar-thumb{background:rgba(100,116,139,.35);border-radius:4px}
</style>`,
}

/**
 * Inject the theme reset, ECharts and the artifact runtime into a cockpit document.
 * @param html - validated document.
 * @param options - runtime sources; `echartsJs` is omitted when ECharts injection is off;
 * `theme` defaults to the document's own declaration (dark when undeclared).
 * @returns the document the render route serves.
 */
export function injectCockpitRuntime(html: string, options: { runtimeJs: string; echartsJs?: string; theme?: CockpitTheme }): string {
  const head = THEME_RESETS[options.theme ?? cockpitDocumentTheme(html)]
    + (options.echartsJs === undefined ? '' : '<script>' + inlineScript(options.echartsJs) + '</script>')
    + '<script>' + inlineScript(options.runtimeJs) + '</script>'
  if (/<\/head\s*>/iu.test(html)) return html.replace(/<\/head\s*>/iu, (match) => head + '\n' + match)
  if (/<html[^>]*>/iu.test(html)) return html.replace(/<html[^>]*>/iu, (match) => match + '\n<head>' + head + '</head>')
  return head + html
}

/**
 * Build the CSP header for a rendered cockpit.
 * @param origin - the DSH origin the sandboxed page may call for gateway traffic.
 * @returns the header value.
 */
export function cockpitCsp(origin: string): string {
  void origin // 保留参数以维持调用方签名；'self' 已覆盖代理场景。
  return [
    // 允许同源：驾驶舱要带会话 Cookie 调宿主的网关（/dsh-artifact-app/gateway/…）。
    // 只给 allow-scripts 会让文档变成不透明源——contentDocument 读不到、Cookie 不发，
    // 表现就是「HTML 明明 200 了，iframe 里一片空白」。
    // allow-forms 与 entry shell 的 iframe sandbox 同合同：正文内嵌的登录表单
    // （同源代理 BI 登录门）需要提交；CSP sandbox 同样传播到嵌套 iframe。
    'sandbox allow-scripts allow-same-origin allow-forms',
    "default-src 'none'",
    // 驾驶舱正文允许嵌入同源子 iframe（如门户 /bi-proxy/ 同源代理的外部大屏）。
    // 不写 frame-src 会回落到 default-src 'none'，子 iframe 一律被浏览器拦死，
    // 表现就是「壳正常、主展示区一片空白」。跨源嵌入仍然禁止。
    "frame-src 'self'",
    "style-src 'unsafe-inline'",
    "script-src 'unsafe-inline' 'unsafe-eval'",
    // 素材托管后图片来自门户 origin（绝对 URL），只允许 data:/blob: 会把它们全拦掉。
    "img-src 'self' data: blob: http: https:",
    'font-src data:',
    // 'self' 而不是拼出来的绝对 origin：部署在反向代理后面时，服务端拼的是内部地址
    // （如 http://127.0.0.1:3080），浏览器那侧根本不在这个源上，请求会被 CSP 拦掉。
    "connect-src 'self'",
    "form-action 'none'",
    "base-uri 'none'",
    // 不写 frame-ancestors：驾驶舱在门户里是**三层嵌套**（门户 → DSH → 驾驶舱），
    // 而 frame-ancestors 校验的是整条祖先链；写 'self' 会把最外层门户算成非法祖先，
    // 浏览器直接 ERR_BLOCKED_BY_RESPONSE。嵌入范围由 sandbox 指令约束即可。
  ].join('; ')
}
