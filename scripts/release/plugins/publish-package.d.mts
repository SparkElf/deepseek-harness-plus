/** Type surface for the publish wrapper; the implementation is plain ESM JavaScript. */
export function rewriteTarballWorkspace(
  tarballPath: string,
  repoRoot: string,
): {
  /** The repacked tarball with concrete dependency versions. */
  tarball: string
  /** Every workspace spec replaced, in declaration order. */
  resolved: { field: string; name: string; from: string; to: string }[]
  /** Scratch directory holding the rewritten tarball; the caller removes it. */
  scratch: string
}
