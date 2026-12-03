/**
 * Host routes: the scanner reads an optional `category` frontmatter, and the
 * install-github handler shallow-clone a repository (through the injectable
 * clone runner), copies the skills it holds into the user root, and always
 * removes the temporary checkout.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { handleInstallGithub, parseRepoUrl, scanSkillRoot, type SkillRoutesDeps } from '../src/index.ts'

let home: string
let checkout: string | undefined

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dsh-skill-home-'))
  checkout = undefined
})
afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

/** A clone runner that writes a repository layout into the checkout it is given. */
function depsWithClone(files: Record<string, string>, fail?: Error): SkillRoutesDeps {
  return {
    dshHome: home,
    agentsHome: join(home, 'agents'),
    customSkillDirs: [],
    snapshotProject: async () => ({ skills: [], complete: true }),
    pathOf: async () => undefined,
    activeSessionCwds: () => [],
    logger: { warn: () => { /* the handler surfaces the error to the caller */ } },
    cloneRepo: async (_url, dest) => {
      checkout = dest
      if (fail !== undefined) throw fail
      for (const [relative, content] of Object.entries(files)) {
        const target = join(dest, relative)
        await mkdir(join(target, '..'), { recursive: true })
        await writeFile(target, content, 'utf8')
      }
    },
  }
}

const skillFile = (name: string, category?: string): string =>
  `---\nname: ${name}\ndescription: ${name} description\n${category === undefined ? '' : 'category: ' + category + '\n'}---\n# ${name}\nbody\n`

describe('parseRepoUrl', () => {
  it('accepts github.com repositories and rejects everything else', () => {
    expect(parseRepoUrl('https://github.com/acme/skills')).toEqual({ owner: 'acme', repo: 'skills', url: 'https://github.com/acme/skills' })
    expect(parseRepoUrl('https://github.com/acme/skills.git')).toEqual({ owner: 'acme', repo: 'skills', url: 'https://github.com/acme/skills' })
    expect(parseRepoUrl('https://gitlab.com/acme/skills')).toBeUndefined()
    expect(parseRepoUrl('https://github.com/acme')).toBeUndefined()
    expect(parseRepoUrl('nonsense')).toBeUndefined()
  })
})

describe('scanSkillRoot category', () => {
  it('reads the optional category frontmatter and omits it when absent', async () => {
    const root = join(home, 'root')
    await mkdir(join(root, 'coded'), { recursive: true })
    await writeFile(join(root, 'coded', 'SKILL.md'), skillFile('coded', 'coding'), 'utf8')
    await mkdir(join(root, 'plain'), { recursive: true })
    await writeFile(join(root, 'plain', 'SKILL.md'), skillFile('plain'), 'utf8')
    const found = await scanSkillRoot(root, 'user-dsh')
    expect(found.find(skill => skill.name === 'coded')?.category).toBe('coding')
    expect(found.find(skill => skill.name === 'plain')?.category).toBeUndefined()
  })
})

describe('handleInstallGithub', () => {
  it('copies repository skills into the user root and removes the checkout', async () => {
    const deps = depsWithClone({ 'skills/my-skill/SKILL.md': skillFile('my-skill', 'coding') })
    const result = await handleInstallGithub(deps, { url: 'https://github.com/acme/skills' })
    expect(result).toEqual({ ok: true, installed: ['my-skill'], repo: 'skills' })
    expect(existsSync(join(home, 'skills', 'my-skill', 'SKILL.md'))).toBe(true)
    expect(checkout).toBeDefined()
    expect(existsSync(checkout as string)).toBe(false)
  })

  it('installs a flat markdown skill as a named directory', async () => {
    const deps = depsWithClone({ 'flat-skill.md': skillFile('flat-skill') })
    const result = await handleInstallGithub(deps, { url: 'https://github.com/acme/skills' })
    expect(result.installed).toEqual(['flat-skill'])
    expect(existsSync(join(home, 'skills', 'flat-skill', 'SKILL.md'))).toBe(true)
  })

  it('rejects a non-GitHub URL before cloning', async () => {
    const deps = depsWithClone({})
    await expect(handleInstallGithub(deps, { url: 'https://gitlab.com/acme/skills' })).rejects.toThrow('not a github.com repository URL')
    expect(checkout).toBeUndefined()
  })

  it('reports a repository with no skills and still removes the checkout', async () => {
    const deps = depsWithClone({ 'README.md': '# nothing' })
    await expect(handleInstallGithub(deps, { url: 'https://github.com/acme/skills' })).rejects.toThrow('repository holds no skills')
    expect(existsSync(checkout as string)).toBe(false)
  })

  it('propagates a clone failure and removes the checkout', async () => {
    const deps = depsWithClone({}, new Error('git clone failed: offline'))
    await expect(handleInstallGithub(deps, { url: 'https://github.com/acme/skills' })).rejects.toThrow('git clone failed: offline')
    expect(existsSync(checkout as string)).toBe(false)
  })
})
