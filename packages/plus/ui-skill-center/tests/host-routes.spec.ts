/**
 * Host routes: the scanner reads an optional `category` frontmatter, and the
 * install-github handler shallow-clone a repository (through the injectable
 * clone runner), copies the skills it holds into the user root, and always
 * removes the temporary checkout.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  handleInstallGithub, listPackageFiles, makeRoutes, packageOf, parseRepoUrl, readPackageFile, readSkillIcon, resolvePackage, ROUTES, scanSkillRoot,
  type SkillRoutesDeps,
} from '../src/index.ts'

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
    contentOf: async () => undefined,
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

describe('scanSkillRoot summary', () => {
  it('reads the optional summary frontmatter and omits it when absent', async () => {
    const root = join(home, 'root')
    await mkdir(join(root, 'brief'), { recursive: true })
    await writeFile(join(root, 'brief', 'SKILL.md'), '---\nname: brief\ndescription: brief description\nsummary: 一句话简介\n---\n# brief\nbody\n', 'utf8')
    await mkdir(join(root, 'plain'), { recursive: true })
    await writeFile(join(root, 'plain', 'SKILL.md'), skillFile('plain'), 'utf8')
    const found = await scanSkillRoot(root, 'user-dsh')
    expect(found.find(skill => skill.name === 'brief')?.summary).toBe('一句话简介')
    expect(found.find(skill => skill.name === 'plain')).not.toHaveProperty('summary')
  })
})

describe('list route summary', () => {
  it('serves the registry summary and the scanned frontmatter summary', async () => {
    await mkdir(join(home, 'skills', 'scanned-skill'), { recursive: true })
    await writeFile(join(home, 'skills', 'scanned-skill', 'SKILL.md'), '---\nname: scanned-skill\ndescription: scanned description\nsummary: 扫描简介\n---\n# scanned\nbody\n', 'utf8')
    const deps: SkillRoutesDeps = {
      dshHome: home,
      agentsHome: join(home, 'agents'),
      customSkillDirs: [],
      snapshotProject: async () => ({
        skills: [{
          name: 'registry-skill',
          description: 'registry description',
          summary: '注册简介',
          invocation: { modelInvocable: true, userInvocable: true },
          source: 'bundled',
          provider: 'test-provider',
        }],
        complete: true,
      }),
      pathOf: async () => undefined,
      contentOf: async () => undefined,
      activeSessionCwds: () => [],
      logger: { warn: () => { /* the route reports its own failures */ } },
      cloneRepo: async () => { /* unused by the list route */ },
    }
    const route = makeRoutes(deps).find(entry => entry.path === ROUTES.list)
    if (route === undefined) throw new Error('list route missing')
    let body = ''
    const req = { url: `${ROUTES.list}?cwd=${encodeURIComponent(home)}` } as IncomingMessage
    const res = { writeHead: () => undefined, end: (text: string) => { body = text } } as unknown as ServerResponse
    await route.handler(req, res)
    const payload = JSON.parse(body) as { groups: { key: string; skills: { name: string; summary?: string }[] }[] }
    const bundled = payload.groups.find(group => group.key === 'bundled')
    expect(bundled?.skills.find(skill => skill.name === 'registry-skill')?.summary).toBe('注册简介')
    const user = payload.groups.find(group => group.key === 'user-dsh')
    expect(user?.skills.find(skill => skill.name === 'scanned-skill')?.summary).toBe('扫描简介')
  })
})

describe('list route package artwork', () => {
  const icon = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4='

  /** A bundled registry skill whose file sits inside a named temp package. */
  async function packageSkill(name: string): Promise<{ skillFile: string; manifest: string }> {
    const pkg = join(home, 'node_modules', '@test', 'pkg')
    const skillFile = join(pkg, 'skills', name, 'SKILL.md')
    await mkdir(join(pkg, 'skills', name), { recursive: true })
    await writeFile(skillFile, skillFileContent(name), 'utf8')
    const manifest = join(pkg, 'package.json')
    await writeFile(manifest, JSON.stringify({ name: '@test/pkg', version: '1.0.0' }), 'utf8')
    return { skillFile, manifest }
  }

  const skillFileContent = (name: string): string => `---\nname: ${name}\ndescription: ${name} description\n---\n# ${name}\nbody\n`

  function listDeps(
    skills: { name: string; path?: string }[],
    metaOf: NonNullable<SkillRoutesDeps['pluginMetaOf']>,
    pathOf?: (name: string) => Promise<string | undefined>,
  ): SkillRoutesDeps {
    return {
      dshHome: home,
      agentsHome: join(home, 'agents'),
      customSkillDirs: [],
      snapshotProject: async () => ({
        skills: skills.map(({ name, path }) => ({
          name,
          description: `${name} description`,
          invocation: { modelInvocable: true, userInvocable: true },
          source: 'bundled',
          provider: 'test-provider',
          ...path === undefined ? {} : { path },
        })),
        complete: true,
      }),
      pathOf: pathOf ?? (async () => undefined),
      contentOf: async () => undefined,
      activeSessionCwds: () => [],
      logger: { warn: () => { /* the route reports its own failures */ } },
      cloneRepo: async () => { /* unused by the list route */ },
      pluginMetaOf: metaOf,
    }
  }

  async function listPayload(deps: SkillRoutesDeps): Promise<{ groups: { key: string; skills: { name: string; icon?: string }[] }[] }> {
    const route = makeRoutes(deps).find(entry => entry.path === ROUTES.list)
    if (route === undefined) throw new Error('list route missing')
    let body = ''
    const req = { url: `${ROUTES.list}?cwd=${encodeURIComponent(home)}` } as IncomingMessage
    const res = { writeHead: () => undefined, end: (text: string) => { body = text } } as unknown as ServerResponse
    await route.handler(req, res)
    return JSON.parse(body) as { groups: { key: string; skills: { name: string; icon?: string }[] }[] }
  }

  it('serves the owning package icon for a bundled skill, resolved from its manifest', async () => {
    const { skillFile, manifest } = await packageSkill('demo-skill')
    const calls: [string, string][] = []
    const payload = await listPayload(listDeps([{ name: 'demo-skill', path: skillFile }], (specifier, parentURL) => {
      calls.push([specifier, parentURL])
      return { icon }
    }))
    expect(payload.groups.find(group => group.key === 'bundled')?.skills.find(skill => skill.name === 'demo-skill')?.icon).toBe(icon)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.[0]).toBe('@test/pkg')
    expect(calls[0]?.[1].endsWith('/package.json')).toBe(true)
    expect(decodeURIComponent(new URL(calls[0]?.[1] as string).pathname)).toBe(manifest)
  })

  it('resolves the path through pathOf when the summary omits it, and reads one package once for its skills', async () => {
    const first = await packageSkill('first-skill')
    const second = join(home, 'node_modules', '@test', 'pkg', 'skills', 'second-skill', 'SKILL.md')
    await mkdir(join(second, '..'), { recursive: true })
    await writeFile(second, skillFileContent('second-skill'), 'utf8')
    let calls = 0
    const payload = await listPayload(listDeps(
      [{ name: 'first-skill' }, { name: 'second-skill' }],
      () => { calls += 1; return { icon } },
      async name => name === 'first-skill' ? first.skillFile : second,
    ))
    const bundled = payload.groups.find(group => group.key === 'bundled')
    expect(bundled?.skills.find(skill => skill.name === 'first-skill')?.icon).toBe(icon)
    expect(bundled?.skills.find(skill => skill.name === 'second-skill')?.icon).toBe(icon)
    expect(calls).toBe(1)
  })

  it('omits the icon when the package declares none or the resolver reports an error', async () => {
    const { skillFile } = await packageSkill('plain-skill')
    const none = await listPayload(listDeps([{ name: 'plain-skill', path: skillFile }], () => undefined))
    expect(none.groups.find(group => group.key === 'bundled')?.skills.find(skill => skill.name === 'plain-skill')).not.toHaveProperty('icon')
    const failed = await listPayload(listDeps([{ name: 'plain-skill', path: skillFile }], () => ({ error: 'icon exceeds 256 KiB' })))
    expect(failed.groups.find(group => group.key === 'bundled')?.skills.find(skill => skill.name === 'plain-skill')).not.toHaveProperty('icon')
  })

  it('does not resolve package artwork for scanned user skills', async () => {
    await mkdir(join(home, 'skills', 'user-skill'), { recursive: true })
    await writeFile(join(home, 'skills', 'user-skill', 'SKILL.md'), skillFileContent('user-skill'), 'utf8')
    let calls = 0
    const payload = await listPayload(listDeps([], () => { calls += 1; return { icon } }))
    expect(payload.groups.find(group => group.key === 'user-dsh')?.skills.find(skill => skill.name === 'user-skill')).not.toHaveProperty('icon')
    expect(calls).toBe(0)
  })

  it('keeps the row when the path resolver raises or no package manifest owns the file', async () => {
    const loose = join(home, 'node_modules', 'loose-skill', 'SKILL.md')
    await mkdir(join(loose, '..'), { recursive: true })
    await writeFile(loose, skillFileContent('loose-skill'), 'utf8')
    let calls = 0
    const metaOf: NonNullable<SkillRoutesDeps['pluginMetaOf']> = () => { calls += 1; return { icon } }
    const raised = await listPayload(listDeps([{ name: 'raised-skill' }], metaOf, async () => { throw new Error('provider unavailable') }))
    expect(raised.groups.find(group => group.key === 'bundled')?.skills.find(skill => skill.name === 'raised-skill')).not.toHaveProperty('icon')
    const unowned = await listPayload(listDeps([{ name: 'loose-skill', path: loose }], metaOf))
    expect(unowned.groups.find(group => group.key === 'bundled')?.skills.find(skill => skill.name === 'loose-skill')).not.toHaveProperty('icon')
    expect(calls).toBe(0)
  })

  /** The data URL the host serves for one icon.svg body. */
  const dataUrl = (svg: string): string => 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64')
  const skillSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><rect width="36" height="36" fill="#1FA85C"/></svg>'

  it('serves the skill own icon.svg over the owning package icon', async () => {
    const { skillFile } = await packageSkill('demo-skill')
    await writeFile(join(skillFile, '..', 'icon.svg'), skillSvg, 'utf8')
    let calls = 0
    const payload = await listPayload(listDeps([{ name: 'demo-skill', path: skillFile }], () => { calls += 1; return { icon } }))
    const entry = payload.groups.find(group => group.key === 'bundled')?.skills.find(skill => skill.name === 'demo-skill')
    expect(entry?.icon).toBe(dataUrl(skillSvg))
    // The skill icon answers, so the package resolver is never consulted.
    expect(calls).toBe(0)
  })

  it('falls back to the package icon when the skill declares no icon.svg', async () => {
    const { skillFile } = await packageSkill('plain-skill')
    const payload = await listPayload(listDeps([{ name: 'plain-skill', path: skillFile }], () => ({ icon })))
    expect(payload.groups.find(group => group.key === 'bundled')?.skills.find(skill => skill.name === 'plain-skill')?.icon).toBe(icon)
  })

  it('serves a scanned user skill own icon.svg without consulting the package resolver', async () => {
    const dir = join(home, 'skills', 'user-skill')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'SKILL.md'), skillFileContent('user-skill'), 'utf8')
    await writeFile(join(dir, 'icon.svg'), skillSvg, 'utf8')
    let calls = 0
    const payload = await listPayload(listDeps([], () => { calls += 1; return { icon } }))
    expect(payload.groups.find(group => group.key === 'user-dsh')?.skills.find(skill => skill.name === 'user-skill')?.icon).toBe(dataUrl(skillSvg))
    expect(calls).toBe(0)
  })

  it('ignores an oversized skill icon and falls back to the package icon', async () => {
    const { skillFile } = await packageSkill('big-skill')
    await writeFile(join(skillFile, '..', 'icon.svg'), '<svg>' + 'x'.repeat(256 * 1024) + '</svg>', 'utf8')
    const payload = await listPayload(listDeps([{ name: 'big-skill', path: skillFile }], () => ({ icon })))
    expect(payload.groups.find(group => group.key === 'bundled')?.skills.find(skill => skill.name === 'big-skill')?.icon).toBe(icon)
  })
})

describe('readSkillIcon', () => {
  it('returns undefined when the skill directory holds no icon.svg', async () => {
    const dir = join(home, 'skills', 'no-icon')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'SKILL.md'), '---\nname: no-icon\n---\nbody\n', 'utf8')
    expect(await readSkillIcon(join(dir, 'SKILL.md'))).toBeUndefined()
  })

  it('returns undefined when icon.svg is a directory rather than a regular file', async () => {
    const dir = join(home, 'skills', 'dir-icon')
    await mkdir(join(dir, 'icon.svg'), { recursive: true })
    await writeFile(join(dir, 'SKILL.md'), '---\nname: dir-icon\n---\nbody\n', 'utf8')
    expect(await readSkillIcon(join(dir, 'SKILL.md'))).toBeUndefined()
  })

  it('serves a regular icon.svg as an svg data URL', async () => {
    const dir = join(home, 'skills', 'has-icon')
    await mkdir(dir, { recursive: true })
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>'
    await writeFile(join(dir, 'icon.svg'), svg, 'utf8')
    expect(await readSkillIcon(join(dir, 'SKILL.md'))).toBe('data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64'))
  })
})

describe('skill package files', () => {
  /** A directory bundle with a reference folder, a dot entry, and an escaping symlink. */
  async function bundle(): Promise<string> {
    const dir = join(home, 'skills', 'demo-skill')
    await mkdir(join(dir, 'references'), { recursive: true })
    await writeFile(join(dir, 'SKILL.md'), skillFile('demo-skill'), 'utf8')
    await writeFile(join(dir, '_meta.json'), '{}', 'utf8')
    await writeFile(join(dir, 'references', 'summarize.md'), '# summarize\nreference body\n', 'utf8')
    await writeFile(join(dir, '.hidden'), 'secret', 'utf8')
    await writeFile(join(home, 'outside.md'), 'outside', 'utf8')
    await symlink(join(home, 'outside.md'), join(dir, 'escape.md'))
    return dir
  }

  it('lists the real files of a directory bundle, skipping dot entries and symlinks', async () => {
    const dir = await bundle()
    const listed = await listPackageFiles(packageOf(join(dir, 'SKILL.md')))
    expect(listed.truncated).toBe(false)
    expect(listed.files.map(file => file.path)).toEqual(['_meta.json', 'references/summarize.md', 'SKILL.md'])
    expect(listed.files.every(file => file.size > 0)).toBe(true)
  })

  it('serves a flat Markdown skill as a single-file package', async () => {
    const root = join(home, 'skills')
    await mkdir(root, { recursive: true })
    await writeFile(join(root, 'flat-skill.md'), skillFile('flat-skill'), 'utf8')
    const pkg = packageOf(join(root, 'flat-skill.md'))
    expect(pkg.flat).toBe(true)
    const listed = await listPackageFiles(pkg)
    expect(listed.files.map(file => file.path)).toEqual(['flat-skill.md'])
    await expect(readPackageFile(pkg, 'other.md')).rejects.toThrow('not part of this skill')
  })

  it('reads the main file without frontmatter and a reference verbatim', async () => {
    const dir = await bundle()
    const pkg = packageOf(join(dir, 'SKILL.md'))
    const main = await readPackageFile(pkg, 'SKILL.md')
    expect(main.content).toBe('# demo-skill\nbody\n')
    expect(main.binary).toBe(false)
    const reference = await readPackageFile(pkg, 'references/summarize.md')
    expect(reference.content).toBe('# summarize\nreference body\n')
  })

  it('refuses paths that leave the package', async () => {
    const dir = await bundle()
    const pkg = packageOf(join(dir, 'SKILL.md'))
    await expect(readPackageFile(pkg, '../outside.md')).rejects.toThrow('invalid file path')
    await expect(readPackageFile(pkg, '/etc/passwd')).rejects.toThrow('invalid file path')
    await expect(readPackageFile(pkg, 'references/../../outside.md')).rejects.toThrow('invalid file path')
    await expect(readPackageFile(pkg, 'references\\..\\outside.md')).rejects.toThrow('invalid file path')
  })

  it('marks binary content and truncates an oversized file', async () => {
    const dir = await bundle()
    await writeFile(join(dir, 'blob.bin'), Buffer.from([0x89, 0x50, 0x00, 0x0d]))
    await writeFile(join(dir, 'big.md'), 'a'.repeat(300 * 1024))
    const pkg = packageOf(join(dir, 'SKILL.md'))
    const binary = await readPackageFile(pkg, 'blob.bin')
    expect(binary.binary).toBe(true)
    expect(binary.content).toBe('')
    const big = await readPackageFile(pkg, 'big.md')
    expect(big.truncated).toBe(true)
    expect(big.content.length).toBe(256 * 1024)
  })

  it('resolves the package from the listed path and rejects an unknown skill', async () => {
    const dir = await bundle()
    const deps = depsWithClone({})
    const pkg = await resolvePackage(deps, 'demo-skill', join(dir, 'SKILL.md'), '/ws')
    expect(pkg.main).toBe('SKILL.md')
    expect(pkg.flat).toBe(false)
    await expect(resolvePackage(deps, 'absent', undefined, '/ws')).rejects.toThrow('no readable file')
  })

  it('serves a provider-composed skill from the registry body when no file resolves', async () => {
    const deps: SkillRoutesDeps = {
      ...depsWithClone({}),
      contentOf: async name => name === 'official-plugins' ? '我是官方插件技能正文。\n## Official plugins\n\n[]' : undefined,
    }
    const pkg = await resolvePackage(deps, 'official-plugins', undefined, '/ws')
    expect(pkg.flat).toBe(true)
    expect(pkg.composed).toContain('官方插件技能正文')
    expect(await listPackageFiles(pkg)).toEqual({ files: [{ path: 'SKILL.md', size: Buffer.byteLength(pkg.composed!, 'utf8') }], truncated: false })
    const preview = await readPackageFile(pkg, 'SKILL.md')
    expect(preview.content).toContain('官方插件技能正文')
    expect(preview.binary).toBe(false)
    await expect(readPackageFile(pkg, 'other.md')).rejects.toThrow('not part of this skill')
    const route = makeRoutes(deps).find(entry => entry.path === ROUTES.content)
    if (route === undefined) throw new Error('content route missing')
    let body = ''
    const req = { url: `${ROUTES.content}?name=official-plugins&cwd=${encodeURIComponent(home)}` } as IncomingMessage
    const res = { writeHead: () => undefined, end: (text: string) => { body = text } } as unknown as ServerResponse
    await route.handler(req, res)
    expect(JSON.parse(body).content).toContain('官方插件技能正文')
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
