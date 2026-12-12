// Runner: boot the isolated :3091 carrier without any mock service, capture the
// five-state GUI storyboard through ego, collect the frames from the Windows
// run dir, and encode the demonstration GIF with the record-browser-gif encoder.
// Recording source: real server from this branch tree; no model round is part
// of the demonstrated behavior (connector configuration UI only); the failure
// state is the real unreachable-endpoint path.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runEgoTask } from '../scripts/deploy/verify-kit/boot-target.mjs'
import { seedWechatProfile } from './fixtures/wechat-profile-seed.mjs'

const repo = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), '..')
const RUN_ROOT = join(repo, '.playwright-mcp', 'wechat-connector-gif')
mkdirSync(RUN_ROOT, { recursive: true })
seedWechatProfile(undefined, repo)
rmSync(join(process.env.VERIFY_HOME ?? '/root/.dsh/verify-3091/runtime-home', 'storages', 'wechat_bridge.json'), { force: true })

const { code } = await runEgoTask({
  repo,
  mode: 'source',
  profile: 'web',
  keepHome: true,
  patches: [resolve(repo, 'tests/fixtures/wechat-connector-gif-overlay.yml')],
  task: resolve(repo, 'tests/wechat-connector-gif-3091.mjs'),
  readyTimeout: 180,
})
console.log('RUN-EGO-EXIT:', code)
if (code !== 0) process.exit(code)

/** Collect the storyboard frames from the newest Windows-local run dir. */
const usersDir = '/mnt/c/Users'
const slug = 'wechat-connector-gif-3091'
const candidates = []
for (const user of readdirSync(usersDir)) {
  const base = join(usersDir, user, 'ego', 'verify-kit')
  let entries = []
  try { entries = readdirSync(base) } catch { continue }
  for (const entry of entries) if (entry.startsWith(`${slug}-`)) candidates.push(join(base, entry))
}
candidates.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
const runDir = candidates[0]
if (runDir === undefined) throw new Error('no ego run dir found for the storyboard')
const framesDir = join(RUN_ROOT, 'frames')
mkdirSync(framesDir, { recursive: true })
const source = join(runDir, 'shots', 'gif-frames')
const frames = readdirSync(source).filter(name => name.endsWith('-desktop.png')).sort()
if (frames.length !== 5) throw new Error(`expected 5 storyboard frames, found ${String(frames.length)}: ${frames.join(',')}`)
for (const name of frames) copyFileSync(join(source, name), join(framesDir, name))
console.log('collected frames:', frames.join(', '))

const skillDir = '/root/projects/.agents/skills/record-browser-gif'
const gif = join(RUN_ROOT, 'wechat-connector-demo.gif')
const summary = execFileSync('python3', [
  join(skillDir, 'scripts', 'encode_gif.py'),
  framesDir, gif,
  '--durations', '2,2.5,2,3.5,2.5',
  '--fps', '10', '--max-width', '1200', '--colors', '128',
], { encoding: 'utf8', env: { ...process.env, GIF_SKILL_DIR: skillDir } })
console.log(summary)
console.log('GIF:', gif)
