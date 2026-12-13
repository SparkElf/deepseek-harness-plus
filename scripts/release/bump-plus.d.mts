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
 * Move the reviewed deployment pins on plus-family members to the family version.
 * @param profileDependencies - the reviewed `dshPlus.profile.dependencies` table, mutated in place.
 * @param memberNames - plus-family member package names.
 * @param version - the version the whole family takes.
 * @returns how many pins moved.
 */
export declare function syncProfileMemberPins(
  profileDependencies: Record<string, string>,
  memberNames: ReadonlySet<string>,
  version: string,
): number

/**
 * Bump every plus-family member version, the distribution's member ranges, and the reviewed
 * profile member pins to one version.
 * @param version - the version the whole family takes.
 * @param dryRun - report changes without writing.
 * @returns the manifests and tables that changed.
 */
export declare function bumpPlus(version: string, dryRun?: boolean): BumpChange[]