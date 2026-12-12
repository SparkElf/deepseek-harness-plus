/** Seed the isolated :3091 web profile so the Connectors tab reads the connectors bundle and the WeChat connector as installed and enabled. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdirSync, symlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'

export function seedWechatProfile(verifyHome = process.env.VERIFY_HOME ?? '/root/.dsh/verify-3091/runtime-home', repo = resolve('.')) {
  const path = join(verifyHome, 'profiles', 'web', 'package.json')
  if (!existsSync(path)) throw new Error(`profile missing at ${path}; boot once with --keep-home first`)
  const manifest = JSON.parse(readFileSync(path, 'utf8'))
  manifest.dependencies = {
    ...manifest.dependencies,
    '@deepseek-ai/dsh-client-ui-connectors': '0.3.0-alpha.1',
    '@sparkelf/dsh-wechat': '0.1.0',
  }
  const bundles = manifest.dsh.profile.bundles
  for (const name of ['@deepseek-ai/dsh-client-ui-connectors', '@sparkelf/dsh-wechat']) {
    if (!bundles.includes(name)) bundles.push(name)
  }
  writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n')
  // The profile has no node_modules of its own; link the workspace package so
  // resolveBundleDir's profile anchor resolves it like an installed dependency.
  const scopeDir = join(verifyHome, 'profiles', 'web', 'node_modules', '@sparkelf')
  mkdirSync(scopeDir, { recursive: true })
  const link = join(scopeDir, 'dsh-wechat')
  const target = join(repo, 'downstream', 'packages', 'plugins', 'wechat')
  if (!existsSync(link)) symlinkSync(target, link, 'dir')
  console.log('seeded profile bundles/dependencies and the wechat package link')
}
