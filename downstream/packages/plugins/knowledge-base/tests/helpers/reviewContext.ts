/**
 * Default DataOps review-context answers for fake Host harnesses.
 *
 * The route permission gate resolves `/api/ai/review/context` before any
 * permission-declaring route runs. A stub backend that predates the gate answers
 * that URL with its generic fallback (`{}` or 404), which the gate reads as "no
 * permissions" or "unavailable" and refuses the route. These helpers qualify such
 * a stub with a full-permission operator context, the same shape the disclosure
 * tests build explicitly.
 *
 * A harness must only substitute this answer when the test's own stub did not
 * provide a real context (empty object or 404). Explicit contexts, error statuses
 * and stalled responses pass through untouched: the fail-closed tests depend on
 * them.
 */

/** Every permission key the shipped tool policies and route gate can require. */
export const ALL_REVIEW_PERMISSIONS = [
  'kb:file:read', 'kb:file:write', 'kb:file:delete', 'kb:file:extract',
  'kb:audit:read', 'kb:grant:manage', 'kb:review:decide', 'kb:config:manage',
  'workflow:read', 'workflow:publish', 'workflow:manage',
  'workflow:review:decide', 'workflow:review:global',
] as const

/** A full-permission administrator context, shaped like `/api/ai/review/context`. */
export function adminReviewContext(permissions: readonly string[] = ALL_REVIEW_PERMISSIONS): Record<string, unknown> {
  return {
    userId: 'u-test',
    roleCodes: ['APP_USER'],
    permissions: [...permissions],
    dataScope: { all: true, self: true, departmentCodes: [] },
    review: {
      canReview: true,
      canReviewGlobal: true,
      canManagePermissions: true,
      departments: [],
    },
  }
}

/** One 200 JSON Response carrying the given review context. */
export function reviewContextResponse(context: Record<string, unknown> = adminReviewContext()): Response {
  return new Response(JSON.stringify(context), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

/**
 * Wrap a stub fetch so the review-context URL answers with a real context when
 * the stub's own answer is an empty 200 object or a 404 fallback. Everything else
 * -- explicit contexts, 401/403/500 refusals, stalled promises -- passes through.
 */
export function withReviewContextFallback(inner: typeof fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input)
    const response = await inner(input, init)
    if (!url.includes('/api/ai/review/context')) return response
    if (response.status === 404) return reviewContextResponse()
    if (!response.ok) return response
    let body: unknown
    try {
      body = JSON.parse(await response.clone().text())
    } catch {
      return response
    }
    if (typeof body === 'object' && body !== null && !Array.isArray(body) && Object.keys(body).length === 0) {
      return reviewContextResponse()
    }
    return response
  }) as typeof fetch
}