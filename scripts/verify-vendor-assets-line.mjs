#!/usr/bin/env node
/**
 * 万相静态资产线合同门（verify-vendor-assets-line）。
 *
 * 断言：
 *  1. 单一源：工作区上下文副本 images/workspace/context/provision-vendor-assets.mjs 与资产线核心
 *     assets/vendor-assets/scripts/provision-vendor-assets.mjs 逐字节一致；
 *  2. inputs.lock.json 的 mirrored 行（bytes/sha256）与上下文副本一致；
 *  3. 包内 vendor 树与 manifest 逐文件一致（存在/size/sha256），库集/版本与核心 VENDOR_LIBS pins 一致，
 *     provenance 逐库齐全（integrity/tarball/registry），THIRD_PARTY_NOTICES.md 覆盖每库；
 *  4. package.json：名称、files 白名单精确、非 private、零依赖（payload 包不得引入依赖面）。
 *
 * Usage: node scripts/verify-vendor-assets-line.mjs [--root <repo root>]
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VENDOR_LIBS } from '../assets/vendor-assets/scripts/provision-vendor-assets.mjs';
import { verifyPackageAssets } from '../assets/vendor-assets/scripts/provision-package.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const defaultRoot = resolve(here, '..');

export const PACKAGE_NAME = '@sparkelf/dsh-vendor-assets';
export const EXPECTED_FILES = ['vendor/', 'README.md', 'README.zh.md', 'README.i18n.yaml', 'THIRD_PARTY_NOTICES.md'];
const CORE_REL = 'assets/vendor-assets/scripts/provision-vendor-assets.mjs';
const CONTEXT_REL = 'images/workspace/context/provision-vendor-assets.mjs';
const LOCK_REL = 'images/workspace/inputs.lock.json';
const LOCK_ROW_PATH = 'context/provision-vendor-assets.mjs';

const sha256Hex = (buffer) => createHash('sha256').update(buffer).digest('hex');

/**
 * 校验资产线全部合同；返回问题清单（空＝通过）与统计。
 * @param {string} [root] - 仓库根（缺省为本脚本所在仓库）。
 * @returns {{problems: string[], stats: {files: number, bytes: number, libs: string[]}}} 问题与统计。
 */
export function verifyVendorAssetsLine(root = defaultRoot) {
  const problems = [];
  const stats = { files: 0, bytes: 0, libs: Object.keys(VENDOR_LIBS) };
  const corePath = join(root, CORE_REL);
  const contextPath = join(root, CONTEXT_REL);

  // 1. 单一源：上下文副本逐字节派生。
  if (!existsSync(corePath)) problems.push(`缺资产线核心脚本 ${CORE_REL}`);
  if (!existsSync(contextPath)) problems.push(`缺工作区上下文副本 ${CONTEXT_REL}`);
  let contextBuffer = null;
  if (existsSync(corePath) && existsSync(contextPath)) {
    const coreBuffer = readFileSync(corePath);
    contextBuffer = readFileSync(contextPath);
    if (sha256Hex(coreBuffer) !== sha256Hex(contextBuffer)) {
      problems.push(`上下文副本与资产线核心不一致：${CONTEXT_REL} != ${CORE_REL}（运行 release:assets:sync）`);
    }
  }

  // 2. 锁行与上下文副本一致。
  const lockPath = join(root, LOCK_REL);
  if (!existsSync(lockPath)) {
    problems.push(`缺 ${LOCK_REL}`);
  } else if (contextBuffer) {
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
    const row = lock.mirrored?.find((entry) => entry.path === LOCK_ROW_PATH);
    if (!row) {
      problems.push(`inputs.lock.json mirrored 缺 ${LOCK_ROW_PATH} 行`);
    } else {
      if (row.bytes !== statSync(contextPath).size) problems.push(`inputs.lock.json ${LOCK_ROW_PATH} bytes 与副本不一致：${row.bytes}`);
      if (row.sha256 !== sha256Hex(contextBuffer)) problems.push(`inputs.lock.json ${LOCK_ROW_PATH} sha256 与副本不一致`);
    }
  }

  // 3. 包产物：树/manifest/pins/provenance/许可声明。
  const vendorDir = join(root, 'assets/vendor-assets/vendor');
  if (!existsSync(join(vendorDir, 'manifest.json'))) {
    problems.push('缺 assets/vendor-assets/vendor/manifest.json（运行 release:assets:provision）');
  } else {
    try {
      const { count, totalBytes } = verifyPackageAssets(vendorDir);
      stats.files = count;
      stats.bytes = totalBytes;
    } catch (error) {
      problems.push(String(error?.message ?? error));
    }
  }

  // 4. package.json 白名单与零依赖。
  const manifestPath = join(root, 'assets/vendor-assets/package.json');
  if (!existsSync(manifestPath)) {
    problems.push('缺 assets/vendor-assets/package.json');
  } else {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (manifest.name !== PACKAGE_NAME) problems.push(`包名应为 ${PACKAGE_NAME}，收到 ${manifest.name}`);
    if (manifest.private === true) problems.push('资产包不得 private（宿主在线提取依赖 registry 发布）');
    const files = Array.isArray(manifest.files) ? [...manifest.files].sort() : [];
    const expected = [...EXPECTED_FILES].sort();
    if (JSON.stringify(files) !== JSON.stringify(expected)) {
      problems.push(`files 白名单应精确为 ${expected.join(', ')}，收到 ${files.join(', ') || '(空)'}`);
    }
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      if (manifest[field] && Object.keys(manifest[field]).length > 0) {
        problems.push(`payload 包不得带 ${field}（零依赖合同）`);
      }
    }
  }
  for (const rel of ['assets/vendor-assets/README.md', 'assets/vendor-assets/README.zh.md']) {
    if (!existsSync(join(root, rel))) problems.push(`缺 ${rel}`);
  }
  return { problems, stats };
}

function main(argv) {
  let root = defaultRoot;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--root') root = resolve(argv[++index]);
    else throw new Error(`verify-vendor-assets-line: 未知参数 ${argv[index]}`);
  }
  const { problems, stats } = verifyVendorAssetsLine(root);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`verify-vendor-assets-line: ${problem}`);
    process.exit(1);
  }
  console.log(`verify-vendor-assets-line: ok (${stats.files} files, ${stats.bytes} bytes; libs: ${stats.libs.join(', ')})`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(String(error?.message ?? error));
    process.exit(1);
  }
}