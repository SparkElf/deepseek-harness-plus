/**
 * Resolve a workspace root path against the document base.
 *
 * The portal serves DSH under a per-tab path prefix (`/dsh/t/<token>/`); the route
 * token must ride on every workspace request. At a root mount (standalone DSH) the
 * result is the unchanged root path. Evaluated per call so a route-token renewal
 * (which swaps the document base in place) takes effect immediately.
 */
export const tabUrl = (path: string): string => {
  const base = new URL(document.baseURI)
  const prefix = base.pathname.endsWith('/') ? base.pathname : `${base.pathname}/`
  return prefix + path.replace(/^\/+/u, '')
}

/** 当前挂载的 per-tab 路由令牌；独立部署（根挂载）时返回 null。 */
export const currentTabToken = (): string | null => {
  const matched = /^\/dsh\/t\/([^/]+)/u.exec(window.location.pathname)
  return matched ? matched[1] : null
}