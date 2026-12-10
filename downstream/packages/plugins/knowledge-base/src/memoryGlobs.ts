/**
 * SQLite GLOB 语义的路径匹配（记忆根相对路径），供 memory_search 三参
 * （include_globs/exclude_globs/dims）的读取面预过滤。与 FTS5 侧
 * `kb_memory_meta.path GLOB ?` 同构：`*` 匹配任意字符序列（含 `/`）、
 * `?` 匹配单个字符、`[...]` 字符类（支持 `^` 取反与 `a-z` 范围），大小写敏感。
 * 零依赖：编译成正则，不引入 shell/path 库。
 *
 * @module @sparkelf/dsh-knowledge-base/memory-globs
 */

/** 把一个 SQLite GLOB 模式编译成正则；未闭合的 `[` 按字面量处理（与 SQLite 一致）。 */
export function globToRegExp(pattern: string): RegExp {
  let out = ''
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]!
    if (ch === '*') {
      out += '[\\s\\S]*'
      continue
    }
    if (ch === '?') {
      out += '[\\s\\S]'
      continue
    }
    if (ch === '[') {
      const close = pattern.indexOf(']', i + 1)
      if (close > i) {
        let cls = pattern.slice(i + 1, close)
        let negated = false
        if (cls.startsWith('^')) {
          negated = true
          cls = cls.slice(1)
        }
        // 字符类内只转义正则类元字符；`-` 保留范围语义（SQLite 同）。
        out += `[${negated ? '^' : ''}${cls.replace(/[\]\\]/gu, '\\$&')}]`
        i = close
        continue
      }
    }
    out += ch.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  }
  return new RegExp(`^${out}$`, 'u')
}

/** 路径是否命中集合内任一 glob。 */
export function matchesAnyGlob(path: string, globs: readonly string[]): boolean {
  return globs.some(glob => globToRegExp(glob).test(path))
}

/**
 * 读取面文件集预过滤：exclude 优先于 include（同时命中两者=排除）；
 * include 缺省/空=不限制。与 SQL 侧 `AND (path GLOB …) AND NOT (path GLOB …)` 同构。
 */
export function pathInGlobSet(path: string, includeGlobs?: readonly string[], excludeGlobs?: readonly string[]): boolean {
  if (excludeGlobs !== undefined && excludeGlobs.length > 0 && matchesAnyGlob(path, excludeGlobs)) return false
  if (includeGlobs === undefined || includeGlobs.length === 0) return true
  return matchesAnyGlob(path, includeGlobs)
}
