/** Acceptance screenshots: ego-side viewport set capture, WSL-side asset-branch upload, and sha256 readback. */
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, win32 } from 'node:path'
import { setViewport, DESKTOP_VIEWPORT } from './ego-page.mjs'
import { readablePath } from './paths.mjs'

/** Acceptance viewports: desktop 1440x900 and mobile 390x844. */
export const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
}

/** Local evidence root; captured screenshots archive here by default and are never auto-uploaded. */
export const EVIDENCE_ROOT = process.env.DSH_EVIDENCE_ROOT ?? '/root/.dsh/evidence'

/**
 * Archive captured screenshots into a local evidence directory (default {@link EVIDENCE_ROOT}).
 * This is the default disposition: bytes stay on the host and nothing is pushed to GitHub.
 * @param files - absolute WSL paths of non-empty captured files.
 * @param options - `{dir?}` destination directory; defaults to `<EVIDENCE_ROOT>/shots`.
 * @returns `[{file, path, sha256}]` per archived file.
 */
export function archiveShots(files, { dir } = {}) {
  if (files.length === 0) throw new Error('shot: archiveShots requires at least one file')
  const dest = dir ?? join(EVIDENCE_ROOT, 'shots')
  mkdirSync(dest, { recursive: true })
  return files.map(file => {
    const buffer = readFileSync(file)
    if (buffer.length === 0) throw new Error(`shot: refusing to archive empty file ${file}`)
    const path = join(dest, basename(file))
    copyFileSync(file, path)
    return { file, path, sha256: createHash('sha256').update(buffer).digest('hex') }
  })
}

/**
 * Assert the target GitHub repository is private; fail closed when visibility cannot be proven.
 * Internal screenshots must never reach a public repository, including asset branches.
 * @param repo - local checkout used to resolve the origin slug.
 */
export function assertRepoPrivate(repo = '/root/projects/deepseek-harness-plus') {
  const remoteUrl = execFileSync('git', ['-C', repo, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim()
  const match = remoteUrl.match(/[:/]([^/:]+\/[^/.]+?)(?:\.git)?$/u)
  if (!match) throw new Error(`shot: cannot resolve GitHub slug from origin '${remoteUrl}'`)
  const slug = match[1]
  let visibility
  try {
    visibility = execFileSync('gh', ['repo', 'view', slug, '--json', 'visibility', '-q', '.visibility'], { encoding: 'utf8' }).trim()
  } catch (error) {
    throw new Error(`shot: cannot prove repository privacy for ${slug} (gh failed): ${String(error).slice(0, 160)}`)
  }
  if (visibility !== 'PRIVATE') throw new Error(`shot: refusing GitHub upload to non-private repository ${slug} (visibility=${visibility})`)
}

/**
 * Capture one named screenshot set across viewports, with full-page capture and at most one retry per shot.
 * Runs on the ego (Windows) side. `dir` may be a Windows path, a UNC path, or a WSL absolute path:
 * on the Windows runtime a WSL absolute path is drive-relative (`/root/...` lands in `C:\root\...`),
 * so it is mapped to its UNC form and the bytes land on the WSL filesystem, visible at `dir` from WSL.
 * @param page - ego page.
 * @param options - `{dir, name, viewports?, fullPage?, distro?}`; viewports defaults to desktop+mobile, distro names the WSL distribution for the UNC mapping.
 * @returns `[{name, path, bytes, sha256}]` per captured file; `path` keeps the caller's `dir` form (a WSL dir stays a WSL path).
 */
export async function shotSet(page, { dir, name, viewports = ['desktop', 'mobile'], fullPage = true, distro }) {
  if (!dir || !name) throw new Error('shot: shotSet requires dir and name')
  const fsDir = readablePath(dir, distro)
  mkdirSync(fsDir, { recursive: true })
  const shots = []
  for (const viewport of viewports) {
    const size = VIEWPORTS[viewport]
    if (!size) throw new Error(`shot: unknown viewport '${viewport}' (use desktop/mobile)`)
    await setViewport(page, size, { mobile: viewport === 'mobile' })
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(400)
    const leaf = `${name}-${viewport}.png`
    // A UNC dir is a Windows path: join it in Windows style even when the host runtime is POSIX.
    const file = fsDir.startsWith('\\\\') ? win32.join(fsDir, leaf) : join(fsDir, leaf)
    let lastError
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await page.screenshot({ path: file, fullPage })
        lastError = undefined
        break
      } catch (error) {
        lastError = error
      }
    }
    if (lastError) throw new Error(`shot: screenshot failed twice (viewport=${viewport}): ${String(lastError).slice(0, 200)}`)
    const buffer = readFileSync(file)
    shots.push({ name: `${name}-${viewport}`, path: `${dir}/${leaf}`, bytes: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex') })
  }
  await setViewport(page, DESKTOP_VIEWPORT)
  return shots
}

/**
 * Push screenshots to an asset branch through the shared bare-index uploader (no full-repo clone).
 * WSL side only; opt-in (`publicOk: true`) and private-repository only — the default disposition is
 * local archive via {@link archiveShots}. The uploader refuses protected branches.
 * @param files - absolute WSL paths of non-empty PNG files.
 * @param options - `{branch, repo?, append?, uploader?, publicOk?}`.
 * @returns `[{file, url}]` with the raw GitHub URLs printed by the uploader.
 */
export function uploadShots(files, { branch, repo = '/root/projects/deepseek-harness-plus', append = false, uploader = '/root/.dsh/dsh-upload-screenshot', publicOk = false }) {
  if (process.platform === 'win32') throw new Error('shot: uploadShots runs on the WSL side only')
  if (!branch || files.length === 0) throw new Error('shot: uploadShots requires branch and at least one file')
  if (!publicOk) throw new Error('shot: uploadShots is opt-in; pass publicOk:true (default disposition is local archive via archiveShots)')
  assertRepoPrivate(repo)
  const args = ['--branch', branch, '--repo', repo, '--public-ok', ...append ? ['--append'] : [], ...files]
  const stdout = execFileSync(uploader, args, { encoding: 'utf8' })
  const urls = stdout.trim().split('\n').filter(Boolean)
  if (urls.length !== files.length) throw new Error(`shot: uploader returned ${String(urls.length)} URLs for ${String(files.length)} files`)
  return files.map((file, index) => ({ file, url: urls[index] }))
}

/**
 * Read an uploaded screenshot back and compare its sha256 with the local file.
 * Prefers the raw HTTPS URL with a cache-busting query (the raw CDN caches branch URLs for minutes);
 * when the fetch is blocked or still serves a stale blob, reads the same blob through a temporary
 * bare git fetch of the asset branch, which is authoritative.
 * @param url - raw URL returned by {@link uploadShots}.
 * @param localFile - absolute WSL path of the uploaded file.
 * @param options - `{repo?}` used to resolve the git remote for the fallback readback.
 * @returns `{ok, via, sha256, remoteSha256?, bytes?, httpsRaw?, error?}`.
 */
export async function verifyUpload(url, localFile, { repo = '/root/projects/deepseek-harness-plus' } = {}) {
  const local = createHash('sha256').update(readFileSync(localFile)).digest('hex')
  let httpsRaw
  try {
    const response = await fetch(`${url}?verifykit=${String(Date.now())}`, { redirect: 'follow' })
    if (!response.ok) throw new Error(`HTTP ${String(response.status)}`)
    const buffer = Buffer.from(await response.arrayBuffer())
    const remote = createHash('sha256').update(buffer).digest('hex')
    httpsRaw = { sha256: remote, bytes: buffer.length }
    if (remote === local) return { ok: true, via: 'https-raw', sha256: local, remoteSha256: remote, bytes: buffer.length }
  } catch (fetchError) {
    httpsRaw = { error: String(fetchError).slice(0, 160) }
  }
  const match = url.match(/github\.com\/([^/]+\/[^/]+)\/raw\/([^/]+)\/(.+)$/u)
  if (!match) return { ok: false, via: 'none', sha256: local, httpsRaw, error: 'raw URL not parseable for git readback' }
  const [, slug, branch, basename] = match
  const remoteUrl = execFileSync('git', ['-C', repo, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim()
  const bare = mkdtempSync(join(tmpdir(), 'verify-kit-readback-'))
  try {
    execFileSync('git', ['init', '-q', '--bare', bare])
    execFileSync('git', ['--git-dir', bare, 'fetch', '-q', '--depth=1', remoteUrl, `refs/heads/${branch}:refs/heads/b`], { env: { ...process.env, LEFTHOOK: '0' } })
    const tree = execFileSync('git', ['--git-dir', bare, 'ls-tree', 'refs/heads/b'], { encoding: 'utf8' })
    const line = tree.split('\n').find(entry => entry.endsWith(`\t${basename}`))
    if (!line) return { ok: false, via: 'git-readback', sha256: local, httpsRaw, error: `${basename} absent on ${branch}` }
    const blobSha = line.split(/\s+/u)[2]
    const buffer = execFileSync('git', ['--git-dir', bare, 'cat-file', 'blob', blobSha], { maxBuffer: 64 * 1024 * 1024 })
    const remote = createHash('sha256').update(buffer).digest('hex')
    return { ok: remote === local, via: 'git-readback', sha256: local, remoteSha256: remote, bytes: buffer.length, httpsRaw }
  } finally {
    rmSync(bare, { recursive: true, force: true })
  }
}

/**
 * List captured PNGs in a WSL-accessible shot directory.
 * @param dir - directory path readable on the WSL side.
 * @returns absolute paths of `.png` files, sorted.
 */
export function listShots(dir) {
  return readdirSync(dir).filter(file => file.endsWith('.png')).sort().map(file => join(dir, file))
}
