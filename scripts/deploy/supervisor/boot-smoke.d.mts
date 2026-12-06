/** Boot-log defect scanning and isolated cold-boot sampling for a release mirror. */

/**
 * Return the boot-log lines that report a skipped bundle or a module waiting for activation.
 * @param text - Captured boot output (stdout and stderr).
 * @returns The matching lines, empty when the boot mounted everything it declared.
 */
export function scanBootLog(text: string): string[]

/**
 * Cold-start the mirror's CLI in an isolated home and capture its boot output.
 * @param mirror - Release tree whose apps/cli/lib/bin.js boots.
 * @param profileDirectory - The mirror's installed profile, linked into the throwaway home.
 * @param ceilingMs - Wall-clock budget for the boot to listen before it is sampled and stopped.
 * @returns The captured boot output.
 */
export function sampleBoot(mirror: string, profileDirectory: string, ceilingMs?: number): Promise<string>
