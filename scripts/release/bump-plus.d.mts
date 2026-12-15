/** Type surface for the plus-family bump tool; the implementation is plain ESM JavaScript. */

/** One member whose version or pin moved during a bump. */
export interface BumpChange {
  /** Repository-relative manifest path, or the distribution path for range/pin moves. */
  path: string
  /** Previous version, or a label for range/pin moves. */
  from: string
  /** New version, or a count summary for range/pin moves. */
  to: string
}

/** The runtime version the distribution's compatibility floor names. */
export declare function manifestRuntime(): string

/** Every plus-family member manifest present in the repository, sorted. */
export declare function plusMemberManifests(): string[]

/**
 * Move the reviewed deployment pins of the members bumped this release to the new version.
 * @param profileDependencies - the reviewed `dshPlus.profile.dependencies` table, mutated in place.
 * @param memberNames - package names of the members bumped this release.
 * @param version - the version the bumped members take.
 * @returns how many pins moved.
 */
export declare function syncProfileMemberPins(
  profileDependencies: Record<string, string>,
  memberNames: ReadonlySet<string>,
  version: string,
): number

/**
 * Member directories under packages/plus changed since the previous release commit.
 * @param root - repository root.
 * @param opts - current distribution version and optional base git ref.
 * @returns changed directory basenames, or null when no base commit can be found.
 */
export declare function changedPlusMemberDirs(
  root: string,
  opts?: { currentVersion?: string; baseRef?: string },
): Set<string> | null

/**
 * Bump the distribution and only the named changed members; leave other members untouched.
 * @param version - the version the distribution and bumped members take.
 * @param dryRun - report changes without writing.
 * @param opts - repository root and changed member directory basenames.
 * @returns the manifests and tables that changed.
 */
export declare function bumpPlus(
  version: string,
  dryRun?: boolean,
  opts?: { root?: string; changedMembers: string[] },
): BumpChange[]