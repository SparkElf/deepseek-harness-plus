/**
 * Storage-error alerting for personal memory: notify the guardian session.
 *
 * Memory CRUD reads and writes under the knowledge storage root. When that root
 * becomes inaccessible — a removed local directory, an unmounted remote share —
 * operations fail with a filesystem error. The repair is deliberately NOT done
 * programmatically here: the memory guardian is an agent, so the right response is
 * to hand it a message describing the failure and let it diagnose and repair with
 * its own tools (remount the share, recreate the directory, verify access).
 *
 * This module only decides when a failure is a storage-root problem and raises the
 * alert. The original error is always rethrown so the caller sees the failure; the
 * guardian repairs asynchronously and a later operation succeeds.
 *
 * @module @sparkelf/dsh-knowledge-base/memory-heal
 */

/** Filesystem codes that indicate the storage root itself is unreachable. */
const STORAGE_ROOT_CODES = new Set(['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'ESTALE', 'EIO', 'ENXIO', 'EROFS'])

/**
 * Whether an error looks like storage-root unreachability rather than a logic error.
 * @param error - the thrown value from a memory operation.
 * @returns true when the error carries a filesystem code the guardian could repair.
 */
export function isStorageRootError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' && STORAGE_ROOT_CODES.has(code)
}

/**
 * Run a memory operation; on a storage-root failure, alert the guardian once.
 *
 * The alert is fire-and-forget and must never mask the original error: the caller
 * still sees the failure, while the guardian session receives a message asking it
 * to diagnose and repair the storage. A non-storage error is rethrown untouched.
 *
 * @param operation - the memory CRUD action to run.
 * @param alert - notifies the guardian session about the storage failure.
 * @returns the operation result.
 */
export async function alertGuardianOnStorageError<T>(
  operation: () => Promise<T>,
  alert: (error: unknown) => void,
): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (isStorageRootError(error)) {
      try {
        alert(error)
      } catch {
        // An alert failure must not mask the original storage error.
      }
    }
    throw error
  }
}
