/**
 * Pre-publish freshness gate for the skill center.
 *
 * The host bundle must carry the per-skill icon resolution (`readSkillIcon`) and
 * the client bundle the git-workflow override (`SKILL_KIND_OVERRIDES`); a stale
 * `lib/` left by a pre-rebase build silently drops them (the alpha.149 incident).
 * This gate reads the built artifacts, asserts the symbols survived the build at
 * the occurrence counts the source declares, syntax-checks both bundles, and
 * confirms the skill icon ships in `files`. Any failure refuses the publish.
 *
 * Run after `tsc -b tsconfig.json` (refresh lib/types + host lib/index.js) and
 * `tsdown` (lib/client.js); wired as `prepublishOnly`.
 */
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const PKG = dirname(dirname(fileURLToPath(import.meta.url)))
const failures = []

/** Count substring occurrences (not lines — the client bundle is single-line). */
const occurrences = (text, needle) => text.split(needle).length - 1

function assertMin(file, needle, min) {
  const path = join(PKG, file)
  if (!existsSync(path)) { failures.push(`${file} missing — build before publishing`); return }
  const count = occurrences(readFileSync(path, 'utf8'), needle)
  if (count < min) failures.push(`${file}: ${needle} occurrences ${count} < ${min} (stale lib?)`)
}

assertMin('lib/index.js', 'readSkillIcon', 3)
assertMin('lib/client.js', 'SKILL_KIND_OVERRIDES', 2)
assertMin('lib/client.js', 'skillBrand', 1)

for (const file of ['lib/index.js', 'lib/client.js']) {
  const path = join(PKG, file)
  if (!existsSync(path)) continue
  try {
    execFileSync(process.execPath, ['--check', path], { stdio: 'pipe' })
  } catch (error) {
    failures.push(`${file}: node --check failed: ${String(error.stderr ?? error)}`)
  }
}

const manifest = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8'))
const files = manifest.files ?? []
const coversSkillIcon = files.some(entry => entry === 'skills/**' || entry.startsWith('skills/'))
if (!coversSkillIcon) failures.push('files does not cover skills/ icon.svg')
if (!files.includes('icon-library/**')) failures.push('files does not ship icon-library/**')
if (!existsSync(join(PKG, 'skills/skill-authoring/icon.svg'))) failures.push('skills/skill-authoring/icon.svg absent')

if (failures.length > 0) {
  console.error('skill-center publish freshness gate FAILED:')
  for (const f of failures) console.error('  - ' + f)
  process.exit(1)
}
console.log('skill-center publish freshness gate: lib carries readSkillIcon + SKILL_KIND_OVERRIDES + skillBrand, syntax OK, icons ship.')