#!/usr/bin/env node
/**
 * 资产包预置入口（@sparkelf/dsh-vendor-assets 构建线的 provision 步）。
 *
 * pins 与预置/校验合同单一源在 ./provision-vendor-assets.mjs；本入口在其上产出包级产物：
 *   <out>/                  pinned 字节＋manifest.json（schema 与核心预置合同一致，out 缺省为本包 vendor/）
 *   <out>/manifest.json     追加 provenance 段：每库来源 registry、源包 tarball URL、dist.integrity、fetchedAt
 *   <out>/../THIRD_PARTY_NOTICES.md  上游许可全文（vendor 目录的同级，随包发布）
 *
 * 用法：node provision-package.mjs [--out <vendor-dir>] [--registry <url>]
 * 校验：node provision-package.mjs --verify [--out <vendor-dir>]
 * registry 缺省沿用 npm 自身配置（NPM_CONFIG_REGISTRY / .npmrc）；--registry 覆盖时
 * 同时作用于 npm pack 拉取与 dist 元数据查询。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  VENDOR_LIBS, fetchPackage, installLib, buildManifest, writeManifestAtomic, verifyVendorTree,
} from './provision-vendor-assets.mjs';

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** 上游包随附许可文件的候选名（按序取第一个命中）。 */
const LICENSE_CANDIDATES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE', 'COPYING', 'license.md'];

/**
 * 运行 npm 并捕获输出；非零退出即抛。
 * @param {string[]} args - npm 参数。
 * @returns {string} stdout。
 */
function npm(args) {
  const result = spawnSync('npm', args, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`vendor: npm ${args.join(' ')} 失败：${result.stderr || result.stdout}`);
  }
  return result.stdout;
}

/**
 * 查询 pinned 包的 registry dist 元数据（provenance 用）。
 * @param {string} libName - npm 包名。
 * @param {string} version - pinned 版本。
 * @param {string} registry - registry URL。
 * @returns {{integrity: string, tarball: string}} dist.integrity（sha512 SRI）与 tarball URL。
 */
export function distMeta(libName, version, registry) {
  const printed = npm(['view', `${libName}@${version}`, 'dist.integrity', 'dist.tarball', '--json', '--registry', registry]);
  const parsed = JSON.parse(printed);
  // npm view 多字段返回扁平点号键（dist.integrity / dist.tarball），不是嵌套 dist 对象。
  const integrity = parsed?.['dist.integrity'];
  const tarball = parsed?.['dist.tarball'];
  if (typeof integrity !== 'string' || typeof tarball !== 'string') {
    throw new Error(`vendor: ${libName}@${version} dist 元数据缺 integrity/tarball：${printed}`);
  }
  return { integrity, tarball };
}

/**
 * 提取一个已解包上游包的许可全文；未随附许可文件时回退 package.json license 字段。
 * @param {string} packageDir - 解包后的 package 目录。
 * @param {string} libName - 库名（报错定位用）。
 * @returns {{file: string, text: string}} 许可文件名与全文。
 */
export function licenseOf(packageDir, libName) {
  for (const name of LICENSE_CANDIDATES) {
    const file = join(packageDir, name);
    if (existsSync(file)) return { file: name, text: readFileSync(file, 'utf8') };
  }
  const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
  if (typeof manifest.license !== 'string' || manifest.license === '') {
    throw new Error(`vendor: ${libName} 上游包未随附许可文件且 package.json 无 license 字段`);
  }
  return { file: 'package.json license 字段', text: `上游许可声明（package.json license 字段原文）：\n${manifest.license}\n（上游包未随附许可全文；以上声明及其链接为权威来源。）` };
}

/**
 * 预置资产包：pinned 字节＋带 provenance 的 manifest＋第三方许可声明。
 * @param {string} out - vendor 目录（manifest.json 落其内，THIRD_PARTY_NOTICES.md 落其同级）。
 * @param {string} registry - registry URL（provenance 记录用；拉取沿用进程 npm 配置）。
 * @returns {{count: number, totalBytes: number}} 落盘复核统计。
 */
export function provisionPackage(out, registry) {
  const workDir = mkdtempSync(join(tmpdir(), 'vendor-assets-package-'));
  try {
    const libs = {};
    const sources = {};
    const notices = [];
    const fetchedAt = new Date().toISOString();
    for (const [libName, lib] of Object.entries(VENDOR_LIBS)) {
      const packageDir = fetchPackage(libName, lib.version, workDir);
      libs[libName] = installLib(out, libName, lib.version, packageDir);
      const meta = distMeta(libName, lib.version, registry);
      sources[libName] = {
        package: libName, version: lib.version, registry,
        tarball: meta.tarball, integrity: meta.integrity, fetchedAt,
      };
      const license = licenseOf(packageDir, libName);
      notices.push(`## ${libName}@${lib.version}\n\n来源：npm ${libName}@${lib.version}（${license.file}）\n\n${license.text.trim()}\n`);
      console.log(`  vendor: ${libName}@${lib.version} (${Object.keys(libs[libName].files).length} files)`);
    }
    const manifest = buildManifest(libs);
    manifest.provenance = { line: '@sparkelf/dsh-vendor-assets', registry, generatedAt: fetchedAt, sources };
    writeManifestAtomic(out, manifest);
    const noticesPath = join(out, '..', 'THIRD_PARTY_NOTICES.md');
    writeFileSync(noticesPath, `# Third-party notices\n\n本包 vendor/ 目录再分发以下 pinned npm 包的构建产物（白名单抽取，非整包）。各库许可全文如下，来源与 sha512 integrity 见 vendor/manifest.json 的 provenance 段。\n\n${notices.join('\n')}`);
    chmodSync(noticesPath, 0o644);
    const { count, totalBytes } = verifyVendorTree(out, manifest);
    console.log(`vendor-assets-package-ok ${count} files, ${totalBytes} bytes -> ${out}`);
    return { count, totalBytes };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * 校验资产包产物：树与 manifest 一致、pins 与核心 VENDOR_LIBS 一致、provenance 与许可声明齐全。
 * @param {string} out - vendor 目录（THIRD_PARTY_NOTICES.md 取其同级）。
 * @returns {{count: number, totalBytes: number}} 复核统计。
 */
export function verifyPackageAssets(out) {
  const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
  const { count, totalBytes } = verifyVendorTree(out, manifest);
  const expected = Object.keys(VENDOR_LIBS).sort().join(',');
  const actual = Object.keys(manifest.libs).sort().join(',');
  if (actual !== expected) throw new Error(`vendor: manifest 库集与 pins 不一致：${actual} != ${expected}`);
  for (const [libName, lib] of Object.entries(VENDOR_LIBS)) {
    if (manifest.libs[libName].version !== lib.version) {
      throw new Error(`vendor: manifest ${libName} 版本与 pins 不一致：${manifest.libs[libName].version} != ${lib.version}`);
    }
    const source = manifest.provenance?.sources?.[libName];
    if (!source?.integrity || !source?.tarball || !source?.registry) {
      throw new Error(`vendor: manifest provenance 缺 ${libName} 来源（integrity/tarball/registry）`);
    }
  }
  const noticesPath = join(out, '..', 'THIRD_PARTY_NOTICES.md');
  if (!existsSync(noticesPath)) throw new Error(`vendor: 缺第三方许可声明 ${noticesPath}`);
  const notices = readFileSync(noticesPath, 'utf8');
  for (const libName of Object.keys(VENDOR_LIBS)) {
    if (!notices.includes(libName)) throw new Error(`vendor: 许可声明未覆盖 ${libName}`);
  }
  return { count, totalBytes };
}

function parseArgs(argv) {
  const options = { out: join(PACKAGE_ROOT, 'vendor'), verify: false, registry: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--out') options.out = argv[++index];
    else if (arg === '--verify') options.verify = true;
    else if (arg === '--registry') options.registry = argv[++index];
    else throw new Error(`vendor: 未知参数 ${arg}`);
  }
  return options;
}

function main(argv) {
  const options = parseArgs(argv);
  if (options.registry) process.env.NPM_CONFIG_REGISTRY = options.registry;
  const registry = npm(['config', 'get', 'registry']).trim();
  if (options.verify) {
    const { count, totalBytes } = verifyPackageAssets(options.out);
    console.log(`vendor-assets-package-ok ${count} files, ${totalBytes} bytes (${Object.keys(VENDOR_LIBS).join(', ')})`);
    return;
  }
  provisionPackage(options.out, registry);
}

// 仅作为 CLI 运行时执行 main；被测试/门 import 时不触发。
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(String(error?.message ?? error));
    process.exit(1);
  }
}
