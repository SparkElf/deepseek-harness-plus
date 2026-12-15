import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error The rehearsal entry is runtime JavaScript without declaration artifacts.
import { INSTALL_CHAIN_STATUS_CONTEXT, parseArgs, readImagePins, rehearseTeamImage } from './rehearse-team-image.mjs'

// The entry's contract is exercised with an injected command runner: no spec packs, builds, boots,
// or posts. Every fixture owns its temporary directory and removes it afterward (scripts/AGENTS.md
// execution model). The negative controls prove the gate stops before heavy work when its inputs
// are invalid, and that a red run archives red evidence bound to the rehearsed head.

// Synthetic 40-hex fixtures: they satisfy the entry's revision format without naming a real
// commit (verify-repository-references rejects real commit hashes in maintained sources).
const HEAD = '1234567890abcdef1234567890abcdef12345678'
const SOURCE_BASE = '0123456789abcdef0123456789abcdef01234567'
const PLUS_VERSION = '0.2.9-alpha.999'
const BASE_IMAGE = 'dataops-ai-workspace-plus-base:base-py312-trixie'
const BASE_ID = 'sha256:base0000000000000000000000000000000000000000000000000000000000'
const FINAL_ID = 'sha256:final000000000000000000000000000000000000000000000000000000000'
const CARRIER_BYTES = Buffer.from('fixture carrier tarball bytes')

const fixtures = []
afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'dsh-rehearse-team-image-'))
  fixtures.push(root)
  return root
}

/** A minimal distribution checkout: the pins the entry reads, nothing else. */
function fixtureRepo({ lockRevision = SOURCE_BASE, plusVersion = PLUS_VERSION } = {}) {
  const root = fixture()
  mkdirSync(join(root, 'packages/bundle/plus'), { recursive: true })
  writeFileSync(join(root, 'packages/bundle/plus/package.json'), JSON.stringify({
    name: '@sparkelf/dsh-plus',
    version: plusVersion,
    dshPlus: { sourceBase: { revision: SOURCE_BASE } },
  }))
  mkdirSync(join(root, 'downstream'), { recursive: true })
  writeFileSync(join(root, 'downstream/upstream.lock.json'), JSON.stringify({ revision: lockRevision }))
  return root
}

/**
 * A programmable command runner. Each response matches on command and arguments; an unmatched
 * call fails the run so an unexpected heavy command is a spec failure, not a silent pass.
 */
function fakeRun(responses) {
  const calls = []
  const run = (command, args, opts = {}) => {
    calls.push({ command, args, opts })
    for (const response of responses) {
      if (response.match(command, args)) {
        response.effect?.(args, opts)
        return { status: response.status ?? 0, stdout: response.stdout ?? '', stderr: response.stderr ?? '' }
      }
    }
    return { status: 1, stdout: '', stderr: 'unexpected command: ' + command + ' ' + args.join(' ') }
  }
  return { run, calls }
}

const isScript = name => (command, args) => command === process.execPath && String(args[0]).endsWith(name)
const isBash = name => (command, args) => command === 'bash' && String(args[0]).endsWith(name)

/** Name the green responses so a test can override one by name. */
function namedGreen(root, overrides = {}) {
  const packOut = join(root, '.rehearse-team-image/packs/sparkelf-dsh-plus-' + PLUS_VERSION + '.tgz')
  const named = {
    head: { match: (c, a) => c === 'git' && a[0] === 'rev-parse' && a[1] === 'HEAD', stdout: HEAD + '\n' },
    branch: { match: (c, a) => c === 'git' && a[0] === 'rev-parse' && a[1] === '--abbrev-ref', stdout: 'feat/gov-b-test\n' },
    status: { match: (c, a) => c === 'git' && a[0] === 'status', stdout: '' },
    remote: { match: (c, a) => c === 'git' && a[0] === 'remote', stdout: 'git@github.com:SparkElf/deepseek-harness-plus.git\n' },
    dockerVersion: { match: (c, a) => c === 'docker' && a[0] === 'version', stdout: '27.0.0\n' },
    baseInspect: { match: (c, a) => c === 'docker' && a[0] === 'image' && a[2] === BASE_IMAGE, stdout: BASE_ID + '\n' },
    rehearsalInspect: { match: (c, a) => c === 'docker' && a[0] === 'image' && String(a[2]).startsWith('dataops-ai-workspace-rehearsal:'), stdout: FINAL_ID + '\n' },
    baseTag: { match: (c, a) => c === 'docker' && a[0] === 'tag' },
    pack: { match: isScript('publish-plus.mjs'), effect: () => { mkdirSync(join(root, '.rehearse-team-image/packs'), { recursive: true }); writeFileSync(packOut, CARRIER_BYTES) } },
    prepare: { match: isBash('prepare-inputs.sh') },
    build: { match: isBash('build-workspace-final.sh') },
    verifyPaths: { match: isBash('verify-runtime-paths.sh') },
    verifyImage: { match: isScript('verify-workspace-image.mjs') },
    gh: { match: (c, a) => c === 'gh' && a[0] === 'api' },
    tarManifest: { match: (c, a) => c === 'tar' && a[0] === '-xzOf', stdout: JSON.stringify({ name: '@sparkelf/dsh-plus', version: PLUS_VERSION }) },
  }
  return Object.entries(named).map(([name, response]) => overrides[name] ?? response)
}

const silent = () => {}

describe('readImagePins', () => {
  it('reads the carrier version, sourceBase revision, and committed lock revision', () => {
    const root = fixtureRepo()
    expect(readImagePins(root)).toEqual({ plusVersion: PLUS_VERSION, sourceRevision: SOURCE_BASE, lockRevision: SOURCE_BASE })
  })
})

describe('parseArgs', () => {
  it('resolves the documented options', () => {
    expect(parseArgs(['--repo', '/tmp/x', '--base-image', 'b:1', '--image-repo', 'r', '--tarball', '/tmp/t.tgz', '--evidence-out', '/tmp/e.json', '--post-status', '--dry-run']))
      .toEqual({ repo: '/tmp/x', baseImage: 'b:1', imageRepo: 'r', tarball: '/tmp/t.tgz', evidenceOut: '/tmp/e.json', postStatus: true, dryRun: true })
  })
  it('rejects an unknown option', () => {
    expect(() => parseArgs(['--skip-verify'])).toThrow('unknown option')
  })
})

describe('rehearseTeamImage green path', () => {
  it('runs the single-source chain and binds the evidence to the rehearsed head', async () => {
    const root = fixtureRepo()
    const evidenceOut = join(fixture(), 'evidence.json')
    const { run, calls } = fakeRun(namedGreen(root))
    const result = await rehearseTeamImage({ root, evidenceOut, run, log: silent })
    expect(result.status).toBe('passed')
    expect(result.phases.map(phase => phase.id)).toEqual(['preflight', 'pack-dist', 'prepare-inputs', 'image-build', 'verify'])
    expect(result.phases.every(phase => phase.status === 'passed')).toBe(true)

    const pack = calls.find(call => String(call.args[0]).endsWith('publish-plus.mjs'))
    expect(pack.args).toContain('--dry-run')
    expect(pack.args).toContain('--pack-out')
    const prepare = calls.find(call => String(call.args[0]).endsWith('prepare-inputs.sh'))
    expect(prepare.args).toContain('--public')
    expect(prepare.opts.env.DSH_SOURCE_REPOSITORY).toBe('file://' + root)
    expect(prepare.opts.env.DSH_SOURCE_REVISION).toBe(SOURCE_BASE)
    const build = calls.find(call => String(call.args[0]).endsWith('build-workspace-final.sh'))
    expect(build.opts.env.SKIP_BASE).toBe('1')
    expect(build.opts.env.IMAGE_REPOSITORY).toBe('dataops-ai-workspace-rehearsal')
    expect(build.opts.env.RELEASE_BINDING).toBe('off')
    const tag = calls.find(call => call.command === 'docker' && call.args[0] === 'tag')
    expect(tag.args).toEqual(['tag', BASE_IMAGE, 'dataops-ai-workspace-rehearsal:base-py312-trixie'])
    expect(calls.some(call => String(call.args[0]).endsWith('verify-runtime-paths.sh'))).toBe(true)
    expect(calls.some(call => String(call.args[0]).endsWith('verify-workspace-image.mjs'))).toBe(true)

    const evidence = JSON.parse(readFileSync(evidenceOut, 'utf8'))
    expect(evidence.status).toBe('passed')
    expect(evidence.repoHead).toBe(HEAD)
    expect(evidence.sourceRevision).toBe(SOURCE_BASE)
    expect(evidence.plusVersion).toBe(PLUS_VERSION)
    expect(evidence.baseImageId).toBe(BASE_ID)
    expect(evidence.finalImageId).toBe(FINAL_ID)
    expect(evidence.carrierSha256).toMatch(/^[0-9a-f]{64}$/u)
  })

  it('reuses a candidate tarball without packing when --tarball names one', async () => {
    const root = fixtureRepo()
    const tarball = join(root, 'candidate.tgz')
    writeFileSync(tarball, CARRIER_BYTES)
    const { run, calls } = fakeRun(namedGreen(root))
    const result = await rehearseTeamImage({ root, tarball, run, log: silent })
    expect(result.status).toBe('passed')
    expect(calls.some(call => String(call.args[0]).endsWith('publish-plus.mjs'))).toBe(false)
    expect(result.evidence.carrierTarball).toBe(tarball)
  })
})

describe('rehearseTeamImage negative controls', () => {
  it.each([
    ['dataops-ai-workspace', 'production'],
    ['dataops-ai-workspace-plus-base', 'production base namespace'],
    ['dataops-ai-workspace-candidate', 'candidate release-binding'],
    ['', 'empty'],
  ])('refuses the %s namespace before any command', async imageRepo => {
    const root = fixtureRepo()
    const { run, calls } = fakeRun([])
    const result = await rehearseTeamImage({ root, imageRepo, run, log: silent })
    expect(result.status).toBe('failed')
    expect(calls).toEqual([])
    expect(result.phases[0]).toMatchObject({ id: 'preflight', status: 'failed' })
  })

  it('stops before packing when the tracked tree is dirty', async () => {
    const root = fixtureRepo()
    const { run, calls } = fakeRun(namedGreen(root, { status: { match: (c, a) => c === 'git' && a[0] === 'status', stdout: ' M packages/bundle/plus/src/apply.ts\n' } }))
    const result = await rehearseTeamImage({ root, run, log: silent })
    expect(result.status).toBe('failed')
    expect(result.phases.find(phase => phase.id === 'preflight').detail).toContain('uncommitted')
    for (const id of ['pack-dist', 'prepare-inputs', 'image-build', 'verify']) {
      expect(result.phases.find(phase => phase.id === id).status).toBe('blocked')
    }
    expect(calls.some(call => String(call.args[0]).endsWith('publish-plus.mjs'))).toBe(false)
  })

  it('stops before packing when the base image is absent', async () => {
    const root = fixtureRepo()
    const { run, calls } = fakeRun(namedGreen(root, { baseInspect: { match: (c, a) => c === 'docker' && a[0] === 'image' && a[2] === BASE_IMAGE, status: 1, stderr: 'No such image' } }))
    const result = await rehearseTeamImage({ root, run, log: silent })
    expect(result.status).toBe('failed')
    expect(result.phases.find(phase => phase.id === 'preflight').status).toBe('failed')
    expect(calls.some(call => String(call.args[0]).endsWith('publish-plus.mjs'))).toBe(false)
  })

  it('stops before packing when docker is unreachable', async () => {
    const root = fixtureRepo()
    const { run } = fakeRun(namedGreen(root, { dockerVersion: { match: (c, a) => c === 'docker' && a[0] === 'version', status: 1, stderr: 'Cannot connect to the Docker daemon' } }))
    const result = await rehearseTeamImage({ root, run, log: silent })
    expect(result.status).toBe('failed')
    expect(result.phases.find(phase => phase.id === 'preflight').detail).toContain('Docker daemon')
  })

  it('refuses a sourceBase pin that disagrees with the committed upstream lock', async () => {
    const root = fixtureRepo({ lockRevision: 'f'.repeat(40) })
    const { run, calls } = fakeRun(namedGreen(root))
    const result = await rehearseTeamImage({ root, run, log: silent })
    expect(result.status).toBe('failed')
    expect(result.phases.find(phase => phase.id === 'preflight').detail).toContain('upstream.lock.json')
    expect(calls.some(call => String(call.args[0]).endsWith('publish-plus.mjs'))).toBe(false)
  })

  it('blocks the image phases when packing fails and archives red evidence', async () => {
    const root = fixtureRepo()
    const evidenceOut = join(fixture(), 'evidence.json')
    const { run } = fakeRun(namedGreen(root, { pack: { match: isScript('publish-plus.mjs'), status: 1, stderr: 'governance refused' } }))
    const result = await rehearseTeamImage({ root, evidenceOut, run, log: silent })
    expect(result.status).toBe('failed')
    for (const id of ['prepare-inputs', 'image-build', 'verify']) {
      expect(result.phases.find(phase => phase.id === id).status).toBe('blocked')
    }
    const evidence = JSON.parse(readFileSync(evidenceOut, 'utf8'))
    expect(evidence.status).toBe('failed')
    expect(evidence.repoHead).toBe(HEAD)
  })

  it('blocks build and verify when prepare-inputs fails', async () => {
    const root = fixtureRepo()
    const { run } = fakeRun(namedGreen(root, { prepare: { match: isBash('prepare-inputs.sh'), status: 3, stderr: 'vendor digest mismatch' } }))
    const result = await rehearseTeamImage({ root, run, log: silent })
    expect(result.status).toBe('failed')
    expect(result.phases.find(phase => phase.id === 'image-build').status).toBe('blocked')
    expect(result.phases.find(phase => phase.id === 'verify').status).toBe('blocked')
  })

  it('blocks verify when the image build fails', async () => {
    const root = fixtureRepo()
    const { run } = fakeRun(namedGreen(root, { build: { match: isBash('build-workspace-final.sh'), status: 1, stderr: 'apply-plus profile phase failed' } }))
    const result = await rehearseTeamImage({ root, run, log: silent })
    expect(result.status).toBe('failed')
    expect(result.phases.find(phase => phase.id === 'verify').status).toBe('blocked')
  })

  it('fails when the in-image verification fails', async () => {
    const root = fixtureRepo()
    const { run } = fakeRun(namedGreen(root, { verifyImage: { match: isScript('verify-workspace-image.mjs'), status: 1, stderr: '3 failure(s)' } }))
    const result = await rehearseTeamImage({ root, run, log: silent })
    expect(result.status).toBe('failed')
    expect(result.phases.find(phase => phase.id === 'verify').status).toBe('failed')
  })

  it('refuses a reused tarball whose name or version is not the candidate carrier', async () => {
    const root = fixtureRepo()
    const tarball = join(root, 'wrong.tgz')
    writeFileSync(tarball, CARRIER_BYTES)
    const { run } = fakeRun(namedGreen(root, { tarManifest: { match: (c, a) => c === 'tar' && a[0] === '-xzOf', stdout: JSON.stringify({ name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.1' }) } }))
    const result = await rehearseTeamImage({ root, tarball, run, log: silent })
    expect(result.status).toBe('failed')
    expect(result.phases.find(phase => phase.id === 'pack-dist').detail).toContain('expected @sparkelf/dsh-plus@' + PLUS_VERSION)
  })
})

describe('rehearseTeamImage dry run', () => {
  it('prints the plan without packing, building, verifying, or writing evidence', async () => {
    const root = fixtureRepo()
    const evidenceOut = join(fixture(), 'evidence.json')
    const { run, calls } = fakeRun(namedGreen(root))
    const lines = []
    const result = await rehearseTeamImage({ root, evidenceOut, dryRun: true, run, log: line => lines.push(line) })
    expect(result.status).toBe('dry-run')
    expect(calls.some(call => String(call.args[0]).endsWith('publish-plus.mjs'))).toBe(false)
    expect(calls.some(call => String(call.args[0]).endsWith('build-workspace-final.sh'))).toBe(false)
    expect(calls.some(call => call.command === 'gh')).toBe(false)
    expect(existsSync(evidenceOut)).toBe(false)
    expect(lines.join('\n')).toContain('SKIP_BASE')
  })

  it('reports preflight problems as warnings instead of failing the plan', async () => {
    const root = fixtureRepo()
    const { run } = fakeRun(namedGreen(root, { baseInspect: { match: (c, a) => c === 'docker' && a[0] === 'image' && a[2] === BASE_IMAGE, status: 1, stderr: 'No such image' } }))
    const lines = []
    const result = await rehearseTeamImage({ root, dryRun: true, run, log: line => lines.push(line) })
    expect(result.status).toBe('dry-run')
    expect(lines.join('\n')).toContain('dry run preflight problems')
  })
})

describe('rehearseTeamImage commit status', () => {
  it('posts success for the rehearsed head with the shared context', async () => {
    const root = fixtureRepo()
    const { run, calls } = fakeRun(namedGreen(root))
    const result = await rehearseTeamImage({ root, postStatus: true, run, log: silent })
    expect(result.status).toBe('passed')
    const gh = calls.find(call => call.command === 'gh')
    expect(gh.args[1]).toBe('repos/SparkElf/deepseek-harness-plus/statuses/' + HEAD)
    expect(gh.args).toContain('state=success')
    expect(gh.args).toContain('context=' + INSTALL_CHAIN_STATUS_CONTEXT)
    expect(result.phases.find(phase => phase.id === 'post-status').status).toBe('passed')
  })

  it('posts failure when the rehearsal is red', async () => {
    const root = fixtureRepo()
    const { run, calls } = fakeRun(namedGreen(root, { verifyImage: { match: isScript('verify-workspace-image.mjs'), status: 1, stderr: 'boot failed' } }))
    const result = await rehearseTeamImage({ root, postStatus: true, run, log: silent })
    expect(result.status).toBe('failed')
    const gh = calls.find(call => call.command === 'gh')
    expect(gh.args).toContain('state=failure')
    expect(gh.args.some(arg => String(arg).startsWith('description=') && String(arg).includes('verify'))).toBe(true)
  })

  it('turns a green run red when the status cannot be posted', async () => {
    const root = fixtureRepo()
    const evidenceOut = join(fixture(), 'evidence.json')
    const { run } = fakeRun(namedGreen(root, { gh: { match: (c, a) => c === 'gh' && a[0] === 'api', status: 1, stderr: 'HTTP 403' } }))
    const result = await rehearseTeamImage({ root, postStatus: true, evidenceOut, run, log: silent })
    expect(result.status).toBe('failed')
    expect(result.phases.find(phase => phase.id === 'post-status').status).toBe('failed')
    const evidence = JSON.parse(readFileSync(evidenceOut, 'utf8'))
    expect(evidence.status).toBe('failed')
    expect(evidence.phases.some(phase => phase.id === 'post-status')).toBe(true)
  })
})
