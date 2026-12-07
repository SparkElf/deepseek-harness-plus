#!/usr/bin/env node
/** Kit self-test: isolated :3091 boot + cookie-jar login + shots + upload readback; --mirror boots a release mirror; --portal exercises the live portal carrier. */
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runEgoTask } from './boot-target.mjs'
import { assertLogClean, assertLogReady } from './assert.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const VERIFY_LOG = '/root/.dsh/verify-3091/server.log'

function runEgo(extra) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, [join(here, 'run-ego.mjs'), ...extra], { stdio: 'inherit' })
    child.on('error', rejectPromise)
    child.on('exit', code => resolvePromise(code ?? 1))
  })
}

async function main() {
  if (args.includes('--portal')) {
    const portalUrl = process.env.KIT_SELFTEST_PORTAL ?? 'http://127.0.0.1:3000'
    const code = await runEgo([
      '--task', join(here, 'self-test-portal-task.mjs'),
      '--portal-url', portalUrl,
      '--upload', '--shot-branch', 'verify-kit-selftest-assets',
    ])
    console.log(`[kit-self-test] portal carrier ${portalUrl} exit=${String(code)}`)
    process.exitCode = code
    return
  }
  const repo = args.includes('--mirror')
    ? process.env.KIT_SELFTEST_MIRROR ?? '/root/.dsh/releases/plus/plus-135'
    : process.env.KIT_SELFTEST_REPO ?? '/root/projects/deepseek-harness-plus'
  const { code } = await runEgoTask({
    repo,
    profile: 'web',
    mockPort: 3999,
    task: join(here, 'self-test-task.mjs'),
    extra: ['--upload', '--shot-branch', 'verify-kit-selftest-assets'],
  })
  assertLogReady(VERIFY_LOG)
  assertLogClean(VERIFY_LOG)
  console.log(`[kit-self-test] isolated boot repo=${repo} exit=${String(code)}; runtime.log ready+clean`)
  process.exitCode = code
}

await main()
