/** Type surface for the workspace-protocol gate; the implementation is plain ESM JavaScript. */
export interface WorkspaceSpec {
  /** Manifest field the spec came from, e.g. `dependencies`. */
  field: string
  /** Dependency name. */
  name: string
  /** The declared `workspace:` spec. */
  spec: string
}
export interface ResolvedSpec {
  /** Manifest field the spec came from. */
  field: string
  /** Dependency name. */
  name: string
  /** The original `workspace:` spec. */
  from: string
  /** The concrete version or range written in its place. */
  to: string
}
export declare const DEPENDENCY_FIELDS: readonly string[]
export function workspaceSpecs(manifest: Record<string, unknown>): WorkspaceSpec[]
export function assertNoWorkspaceProtocol(manifest: Record<string, unknown>, label: string): void
export function workspaceVersions(repoRoot: string): Map<string, string>
export function resolveWorkspaceSpec(spec: string, version: string): string
export function resolveWorkspaceManifest(
  manifest: Record<string, unknown>,
  versions: ReadonlyMap<string, string>,
): { manifest: Record<string, unknown>; resolved: ResolvedSpec[] }
export function readTarballManifest(tarballPath: string): Record<string, unknown>
export function tarballManifests(tarballPath: string): { path: string; manifest: Record<string, unknown> }[]
export function assertTarballNoWorkspace(tarballPath: string): void
