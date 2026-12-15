#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const sourceCli = new URL('../core/cli.ts', import.meta.url)
const distCli = new URL('../dist/core/cli.js', import.meta.url)
let runCli

if (existsSync(fileURLToPath(sourceCli))) {
  await import('tsx/esm')
  ;({ runCli } = await import(sourceCli.href))
} else {
  ;({ runCli } = await import(distCli.href))
}

const exitCode = await runCli(process.argv.slice(2))
if (typeof exitCode === 'number' && exitCode !== 0) {
  process.exitCode = codeOrZero(exitCode)
}

function codeOrZero(value) {
  return Number.isInteger(value) ? value : 1
}
