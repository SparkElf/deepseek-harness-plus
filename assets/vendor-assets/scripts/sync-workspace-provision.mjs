#!/usr/bin/env node
/**
 * 把资产线核心预置脚本同步为工作区构建上下文的派生副本，并刷新 inputs.lock.json 的 mirrored 行。
 *
 * 单一源＝assets/vendor-assets/scripts/provision-vendor-assets.mjs；工作区镜像 Dockerfile 仍
 * COPY 上下文副本（逐字节一致），verify-vendor-assets-line 门断言两处与锁行一致。
 * --dataops <dir> 时同时同步 dataops infra/docker-workspace 的同源副本（check-parity.sh 比对）。
 *
 * 用法：node sync-workspace-provision.mjs [--dataops <infra/docker-workspace dir>]
 */
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = join(here, '..', '..', '..');
const CORE = join(repoRoot, 'assets/vendor-assets/scripts/provision-vendor-assets.mjs');
const CONTEXT_COPY = join(repoRoot, 'images/workspace/context/provision-vendor-assets.mjs');
const LOCK = join(repoRoot, 'images/workspace/inputs.lock.json');
const LOCK_ROW_PATH = 'context/provision-vendor-assets.mjs';

/**
 * 同步派生副本并刷新锁行；返回落盘统计。
 * @param {string|null} dataopsDir - dataops infra/docker-workspace 目录（可选）。
 * @returns {{bytes: number, sha256: string, targets: string[]}} 核心脚本摘要与写入目标。
 */
export function syncWorkspaceProvision(dataopsDir) {
  const buffer = readFileSync(CORE);
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const targets = [CONTEXT_COPY];
  if (dataopsDir) targets.push(join(dataopsDir, 'provision-vendor-assets.mjs'));
  for (const target of targets) copyFileSync(CORE, target);

  const lock = JSON.parse(readFileSync(LOCK, 'utf8'));
  const row = lock.mirrored.find((entry) => entry.path === LOCK_ROW_PATH);
  if (!row) throw new Error(`vendor: inputs.lock.json mirrored 缺 ${LOCK_ROW_PATH} 行`);
  row.bytes = statSync(CONTEXT_COPY).size;
  row.sha256 = sha256;
  writeFileSync(LOCK, `${JSON.stringify(lock, null, 2)}\n`);
  return { bytes: row.bytes, sha256, targets };
}

function main(argv) {
  let dataopsDir = null;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--dataops') dataopsDir = argv[++index];
    else throw new Error(`vendor: 未知参数 ${argv[index]}`);
  }
  const { bytes, sha256, targets } = syncWorkspaceProvision(dataopsDir);
  console.log(`vendor-assets-sync-ok ${bytes} bytes sha256=${sha256}`);
  for (const target of targets) console.log(`  -> ${target}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(String(error?.message ?? error));
    process.exit(1);
  }
}