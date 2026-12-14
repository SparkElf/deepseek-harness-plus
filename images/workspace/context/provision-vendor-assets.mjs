#!/usr/bin/env node
/**
 * 万相静态资产预置核心：资产线 @sparkelf/dsh-vendor-assets 的 pins 与预置/校验合同单一源。
 *
 * 从 npm registry 拉取 pinned 包，抽取白名单文件落到 <out>/<lib>@<ver>/，
 * 生成 manifest.json（version/bytes/sha256/integrity）。目录名带版本、内容不可变；
 * manifest.json 原子替换，旧版本目录保留供回滚。integrity 即 SRI，供在线态
 * <script integrity=...> 使用。
 *
 * 两个消费方共用本合同：资产包预置（同目录 provision-package.mjs，在其上追加
 * provenance 与许可声明）；工作区镜像构建（images/workspace/context/provision-vendor-assets.mjs
 * 是本脚本的逐字节派生副本，verify-vendor-assets-line 门断言不漂移）。
 *
 * 预置：node provision-vendor-assets.mjs --out /opt/dataops/vendor [--pin <lib>=<ver> ...]
 * 校验：node provision-vendor-assets.mjs --verify /opt/dataops/vendor
 * 测试：node --test infra/docker-workspace/vendor-assets.test.mjs（dataops 仓）
 *
 * registry 沿用 npm 自身配置（NPM_CONFIG_REGISTRY / .npmrc），镜像构建里即内网可达的镜像源。
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const VENDOR_SCHEMA_VERSION = 1;
export const VENDOR_BASE_URL = '/static/vendor/';

/**
 * pinned 清单：包内路径 -> vendor 相对路径。各库只取报告生成实际引用的产物，
 * 不整包落盘。katex 字体只取 woff2 subset：katex.min.css 的 url() 按
 * woff2 -> woff -> ttf 回退，现代浏览器只命中 woff2，其余格式不会被请求。
 * three 自 r160 起不再发布 UMD 产物，min 指 ESM 的 three.module.min.js，
 * HTML 侧以 <script type="module">（配 importmap）引用。
 */
export const VENDOR_LIBS = {
  echarts: { version: '5.5.0', files: { 'dist/echarts.min.js': 'echarts.min.js' } },
  marked: { version: '12.0.2', files: { 'marked.min.js': 'marked.min.js' } },
  katex: {
    version: '0.16.10',
    files: { 'dist/katex.min.js': 'katex.min.js', 'dist/katex.min.css': 'katex.min.css' },
    fontSubset: { from: 'dist/fonts', to: 'fonts', suffix: '.woff2' },
  },
  gsap: { version: '3.12.5', files: { 'dist/gsap.min.js': 'gsap.min.js', 'dist/ScrollTrigger.min.js': 'ScrollTrigger.min.js' } },
  three: { version: '0.165.0', files: { 'build/three.module.min.js': 'three.module.min.js' } },
};

export const sha256Hex = (buffer) => createHash('sha256').update(buffer).digest('hex');
export const integrityOf = (buffer) => `sha256-${createHash('sha256').update(buffer).digest('base64')}`;

/** 白名单文件必须全部存在；字体 subset 至少命中一个，否则视为包布局漂移。 */
export function collectLibFiles(packageDir, lib) {
  const selected = [];
  for (const [source, target] of Object.entries(lib.files)) {
    const from = join(packageDir, source);
    if (!existsSync(from)) {
      throw new Error(`vendor: 包内缺少白名单文件 ${source}`);
    }
    selected.push({ from, target });
  }
  if (lib.fontSubset) {
    const fontDir = join(packageDir, lib.fontSubset.from);
    const fonts = existsSync(fontDir)
      ? readdirSync(fontDir).filter((name) => name.endsWith(lib.fontSubset.suffix)).sort()
      : [];
    if (fonts.length === 0) {
      throw new Error(`vendor: 字体 subset 为空 ${lib.fontSubset.from}/*${lib.fontSubset.suffix}`);
    }
    for (const name of fonts) {
      selected.push({ from: join(fontDir, name), target: `${lib.fontSubset.to}/${name}` });
    }
  }
  return selected;
}

/**
 * 把一个已解包的 npm 包安装为 <out>/<lib>@<ver>/。
 * 先落 staging 目录再整体 rename，避免半截目录被 nginx/校验读到。
 * 返回 manifest 的 files 段（相对路径 -> bytes/sha256/integrity）。
 */
export function installLib(outDir, libName, version, packageDir) {
  const lib = VENDOR_LIBS[libName];
  if (!lib) throw new Error(`vendor: 未知库 ${libName}`);
  const selected = collectLibFiles(packageDir, lib);
  const finalDir = join(outDir, `${libName}@${version}`);
  const stagingDir = join(outDir, `${libName}@${version}.staging-${process.pid}`);
  rmSync(stagingDir, { recursive: true, force: true });
  mkdirSync(stagingDir, { recursive: true });
  // nginx worker（www-data/nobody）要能穿越目录读文件：显式 0755/0644，不依赖构建机 umask
  // （umask 077 会把目录落成 0700、copyFileSync 文件落成 0600，导致代理 403）。
  chmodSync(stagingDir, 0o755);
  const files = {};
  for (const { from, target } of selected) {
    const to = join(stagingDir, target);
    const parent = join(to, '..');
    mkdirSync(parent, { recursive: true });
    chmodSync(parent, 0o755);
    copyFileSync(from, to);
    chmodSync(to, 0o644);
    const buffer = readFileSync(to);
    if (buffer.length === 0) throw new Error(`vendor: 空文件 ${libName}@${version}/${target}`);
    files[target] = { bytes: buffer.length, sha256: sha256Hex(buffer), integrity: integrityOf(buffer) };
  }
  mkdirSync(outDir, { recursive: true });
  chmodSync(outDir, 0o755);
  // 版本目录内容不可变：同名目录只会在重建/修复时出现，整目录替换。
  rmSync(finalDir, { recursive: true, force: true });
  renameSync(stagingDir, finalDir);
  return { version, dir: `${libName}@${version}`, files };
}

export function buildManifest(libs) {
  return {
    schemaVersion: VENDOR_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    baseUrl: VENDOR_BASE_URL,
    libs,
  };
}

/** manifest.json 原子写入：临时文件 + rename，读方永远看到完整清单。 */
export function writeManifestAtomic(outDir, manifest) {
  const tmp = join(outDir, `manifest.json.tmp-${process.pid}`);
  writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`);
  chmodSync(tmp, 0o644);
  renameSync(tmp, join(outDir, 'manifest.json'));
}

/**
 * 校验 vendor 树与 manifest 一致：逐文件存在/size/sha256。
 * 路径必须落在版本目录内（拒绝绝对路径与 .. 段），防清单被篡改后越界读。
 */
export function verifyVendorTree(outDir, manifest) {
  if (manifest?.schemaVersion !== VENDOR_SCHEMA_VERSION) {
    throw new Error(`vendor: manifest schemaVersion 应为 ${VENDOR_SCHEMA_VERSION}`);
  }
  if (manifest.baseUrl !== VENDOR_BASE_URL) {
    throw new Error(`vendor: manifest baseUrl 应为 ${VENDOR_BASE_URL}`);
  }
  const libs = manifest.libs;
  if (!libs || typeof libs !== 'object' || Object.keys(libs).length === 0) {
    throw new Error('vendor: manifest libs 为空');
  }
  let count = 0;
  let totalBytes = 0;
  for (const [libName, lib] of Object.entries(libs)) {
    if (lib.dir !== `${libName}@${lib.version}`) {
      throw new Error(`vendor: ${libName} 目录名与版本不一致：${lib.dir}`);
    }
    for (const [target, entry] of Object.entries(lib.files)) {
      const segments = `${lib.dir}/${target}`.split('/');
      if (segments.some((part) => part === '..' || part === '' || part.startsWith('/') || target.startsWith('/'))) {
        throw new Error(`vendor: 非法相对路径 ${lib.dir}/${target}`);
      }
      const file = join(outDir, lib.dir, target);
      if (!existsSync(file)) throw new Error(`vendor: 缺少文件 ${lib.dir}/${target}`);
      const buffer = readFileSync(file);
      if (buffer.length !== entry.bytes) {
        throw new Error(`vendor: size 不一致 ${lib.dir}/${target}: ${buffer.length} != ${entry.bytes}`);
      }
      if (sha256Hex(buffer) !== entry.sha256) {
        throw new Error(`vendor: sha256 不一致 ${lib.dir}/${target}`);
      }
      count += 1;
      totalBytes += buffer.length;
    }
  }
  return { count, totalBytes };
}

/**
 * npm pack 拉取 pinned tarball 并解包；返回解包后的 package 目录。
 * @param {string} libName - npm 包名（与 VENDOR_LIBS 键一致）。
 * @param {string} version - pinned 版本。
 * @param {string} workDir - 临时工作目录（pack/extract 落其下，调用方负责清理）。
 * @returns {string} 解包后的 package 目录路径。
 */
export function fetchPackage(libName, version, workDir) {
  const packDir = mkdtempSync(join(workDir, 'pack-'));
  const packed = spawnSync('npm', [
    'pack', `${libName}@${version}`, '--pack-destination', packDir,
    '--fetch-retries=5', '--fetch-retry-maxtimeout=30000', '--fetch-timeout=120000',
  ], { encoding: 'utf8' });
  if (packed.status !== 0) {
    throw new Error(`vendor: npm pack ${libName}@${version} 失败：${packed.stderr || packed.stdout}`);
  }
  const tarball = readdirSync(packDir).find((name) => name.endsWith('.tgz'));
  if (!tarball) throw new Error(`vendor: npm pack 未产出 tarball（${libName}@${version}）`);
  const extractDir = mkdtempSync(join(workDir, 'extract-'));
  const extracted = spawnSync('tar', ['-xzf', join(packDir, tarball), '-C', extractDir], { encoding: 'utf8' });
  if (extracted.status !== 0) {
    throw new Error(`vendor: 解包失败 ${tarball}：${extracted.stderr}`);
  }
  return join(extractDir, 'package');
}

function parseArgs(argv) {
  const options = { out: null, verify: null, pins: {} };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--out') options.out = argv[++index];
    else if (arg === '--verify') options.verify = argv[++index];
    else if (arg === '--pin') {
      const pin = argv[++index] ?? '';
      const eq = pin.indexOf('=');
      if (eq <= 0) throw new Error(`vendor: --pin 需要 <lib>=<ver>，收到 ${pin}`);
      options.pins[pin.slice(0, eq)] = pin.slice(eq + 1);
    } else throw new Error(`vendor: 未知参数 ${arg}`);
  }
  return options;
}

function main(argv) {
  const options = parseArgs(argv);
  if (options.verify) {
    const manifest = JSON.parse(readFileSync(join(options.verify, 'manifest.json'), 'utf8'));
    const { count, totalBytes } = verifyVendorTree(options.verify, manifest);
    console.log(`vendor-ok ${count} files, ${totalBytes} bytes (${Object.keys(manifest.libs).join(', ')})`);
    return;
  }
  if (!options.out) throw new Error('vendor: 需要 --out <dir> 或 --verify <dir>');
  for (const libName of Object.keys(options.pins)) {
    if (!VENDOR_LIBS[libName]) throw new Error(`vendor: --pin 未知库 ${libName}`);
  }
  const workDir = mkdtempSync(join(tmpdir(), 'dataops-vendor-'));
  try {
    const libs = {};
    for (const [libName, lib] of Object.entries(VENDOR_LIBS)) {
      const version = options.pins[libName] ?? lib.version;
      const packageDir = fetchPackage(libName, version, workDir);
      libs[libName] = installLib(options.out, libName, version, packageDir);
      console.log(`  vendor: ${libName}@${version} (${Object.keys(libs[libName].files).length} files)`);
    }
    const manifest = buildManifest(libs);
    writeManifestAtomic(options.out, manifest);
    // build 断言：落盘后立即按 manifest 复核存在/size/sha256，坏产物不出构建。
    const { count, totalBytes } = verifyVendorTree(options.out, manifest);
    console.log(`vendor-ok ${count} files, ${totalBytes} bytes -> ${options.out}`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

// 仅作为 CLI 运行时执行 main；被测试 import 时不触发。
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(String(error?.message ?? error));
    process.exit(1);
  }
}

export { main as provisionVendorAssetsMain };