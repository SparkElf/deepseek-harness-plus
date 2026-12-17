#!/usr/bin/env bash
# 在可访问外网的机器上导出 npm tarball 与 Python wheel（Windows 跨平台或本机 Linux 原生），
# 形成可拷入内网的 seed 目录（供 import-packages.sh 灌入 Astrum hosted 仓库）。
set -euo pipefail

OUT_DIR=""
NPM_LOCK=""
NPM_LIST=""
NPM_REGISTRY=""
PLATFORM="win_amd64"
IMPLEMENTATION="cp"
ABI=""
NATIVE=0
SKIP_NPM=0
SKIP_PIP=0
REQ_FILES=()
PY_VERSIONS=()

log() { printf '[export-packages] %s\n' "$*" >&2; }
die() { printf '[export-packages] 错误: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
用法:
  export-packages.sh --out DIR [--npm-lock FILE | --npm-list FILE]
                     [--pip-requirements FILE]... [选项]

参数:
  --out DIR                 必需。输出 seed 目录（会创建 npm/ 与 pypi/ 子目录）
  --npm-lock FILE           从 package-lock.json（lockfileVersion 2/3）提取完整依赖闭包，
                            逐个 npm pack name@version 导出 tarball
  --npm-list FILE           纯文本清单，每行一个 name@version（# 开头为注释），逐个 npm pack
  --npm-registry URL        指定 npm 拉取使用的 registry（默认使用当前 npm 配置）
  --pip-requirements FILE   requirements.txt（可重复传入）；按目标平台下载 wheel
  --python-version VER      目标 Python 版本（可重复传入；默认 3.12），例如 3.11 3.12 3.13
  --platform PLATFORM       pip 目标平台，默认 win_amd64
  --implementation IMPL     pip 目标实现，默认 cp（CPython）
  --abi ABI                 覆盖 pip --abi（默认按 --python-version 生成 cpXY，如 cp312）
  --native                  按当前运行环境下载 wheel（不传 --platform/--python-version/--abi；
                            要求运行环境与目标一致，例如在 Linux x86_64 + Python 3.12 上导出
                            AI 工作区镜像的 Linux wheel 清单）
  --skip-npm                跳过 npm 导出
  --skip-pip                跳过 Python wheel 导出
  -h, --help                显示帮助

示例:
  export-packages.sh --out seed \
    --npm-lock ./package-lock.json \
    --pip-requirements ./requirements.txt \
    --python-version 3.12 --python-version 3.13 \
    --platform win_amd64

说明:
  - Python 侧使用 `pip download --only-binary=:all:` 下载跨平台 wheel；没有 win_amd64
    或纯 Python wheel 的包会直接报错（不导出 sdist，避免内网编译）。
  - 输出目录里会生成 npm/SHA256SUMS、pypi/SHA256SUMS 与 MANIFEST.txt。
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --out)
      [ $# -ge 2 ] || die "--out 需要一个值"
      OUT_DIR="$2"; shift 2 ;;
    --out=*)
      OUT_DIR="${1#*=}"; shift ;;
    --npm-lock)
      [ $# -ge 2 ] || die "--npm-lock 需要一个值"
      NPM_LOCK="$2"; shift 2 ;;
    --npm-lock=*)
      NPM_LOCK="${1#*=}"; shift ;;
    --npm-list)
      [ $# -ge 2 ] || die "--npm-list 需要一个值"
      NPM_LIST="$2"; shift 2 ;;
    --npm-list=*)
      NPM_LIST="${1#*=}"; shift ;;
    --npm-registry)
      [ $# -ge 2 ] || die "--npm-registry 需要一个值"
      NPM_REGISTRY="$2"; shift 2 ;;
    --npm-registry=*)
      NPM_REGISTRY="${1#*=}"; shift ;;
    --pip-requirements)
      [ $# -ge 2 ] || die "--pip-requirements 需要一个值"
      REQ_FILES+=("$2"); shift 2 ;;
    --pip-requirements=*)
      REQ_FILES+=("${1#*=}"); shift ;;
    --python-version)
      [ $# -ge 2 ] || die "--python-version 需要一个值"
      PY_VERSIONS+=("$2"); shift 2 ;;
    --python-version=*)
      PY_VERSIONS+=("${1#*=}"); shift ;;
    --platform)
      [ $# -ge 2 ] || die "--platform 需要一个值"
      PLATFORM="$2"; shift 2 ;;
    --platform=*)
      PLATFORM="${1#*=}"; shift ;;
    --implementation)
      [ $# -ge 2 ] || die "--implementation 需要一个值"
      IMPLEMENTATION="$2"; shift 2 ;;
    --implementation=*)
      IMPLEMENTATION="${1#*=}"; shift ;;
    --abi)
      [ $# -ge 2 ] || die "--abi 需要一个值"
      ABI="$2"; shift 2 ;;
    --abi=*)
      ABI="${1#*=}"; shift ;;
    --native)
      NATIVE=1; shift ;;
    --skip-npm)
      SKIP_NPM=1; shift ;;
    --skip-pip)
      SKIP_PIP=1; shift ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      die "未知参数: $1（--help 查看用法）" ;;
  esac
done

[ -n "$OUT_DIR" ] || die "缺少 --out DIR"
if [ "$SKIP_NPM" = 0 ] && [ -z "$NPM_LOCK" ] && [ -z "$NPM_LIST" ]; then
  die "请提供 --npm-lock FILE 或 --npm-list FILE，或加 --skip-npm 跳过 npm"
fi
if [ -n "$NPM_LOCK" ] && [ -n "$NPM_LIST" ]; then
  die "--npm-lock 与 --npm-list 只能二选一"
fi
if [ -n "$NPM_LOCK" ] && [ ! -f "$NPM_LOCK" ]; then
  die "npm lock 文件不存在: $NPM_LOCK"
fi
if [ -n "$NPM_LIST" ] && [ ! -f "$NPM_LIST" ]; then
  die "npm 清单不存在: $NPM_LIST"
fi
if [ "$SKIP_PIP" = 0 ] && [ "${#REQ_FILES[@]}" -eq 0 ]; then
  die "请提供 --pip-requirements FILE，或加 --skip-pip 跳过 Python"
fi
if [ "${#REQ_FILES[@]}" -gt 0 ]; then
  for req in "${REQ_FILES[@]}"; do
    [ -f "$req" ] || die "requirements 文件不存在: $req"
  done
fi
if [ "${#PY_VERSIONS[@]}" -eq 0 ]; then
  PY_VERSIONS=("3.12")
fi

NPM_OUT="$OUT_DIR/npm"
PYPI_OUT="$OUT_DIR/pypi"
mkdir -p "$NPM_OUT" "$PYPI_OUT"

FAILURES=0

if [ "$SKIP_NPM" = 0 ]; then
  command -v npm >/dev/null 2>&1 || die "本机没有 npm 命令，无法导出 npm tarball（或加 --skip-npm）"
  NPM_LIST_FILE="$OUT_DIR/npm-packages.txt"
  if [ -n "$NPM_LOCK" ]; then
    command -v node >/dev/null 2>&1 || die "解析 package-lock.json 需要 node 命令"
    if ! node -e '
      const fs = require("fs");
      const lock = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      const packages = lock.packages;
      if (!packages || typeof packages !== "object") {
        console.error("package-lock.json 没有 packages 字段（lockfileVersion 1 不支持，请改用 --npm-list）");
        process.exit(2);
      }
      const out = new Set();
      for (const [key, val] of Object.entries(packages)) {
        if (!key) continue;
        const idx = key.lastIndexOf("node_modules/");
        if (idx < 0 || !val || typeof val !== "object") continue;
        if (val.link) continue;
        const name = typeof val.name === "string" && val.name ? val.name : key.slice(idx + "node_modules/".length);
        const version = val.version;
        if (name && version) out.add(name + "@" + version);
      }
      for (const spec of [...out].sort()) console.log(spec);
    ' "$NPM_LOCK" > "$NPM_LIST_FILE"; then
      die "解析 $NPM_LOCK 失败"
    fi
  else
    sed -e 's/#.*$//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' "$NPM_LIST" | sed '/^$/d' > "$NPM_LIST_FILE"
  fi
  total_npm="$(wc -l < "$NPM_LIST_FILE" | tr -d ' ')"
  log "npm: 准备导出 $total_npm 个包 -> $NPM_OUT"
  index=0
  while IFS= read -r raw || [ -n "$raw" ]; do
    line="$(printf '%s' "$raw" | sed -e 's/#.*$//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
    [ -n "$line" ] || continue
    spec="${line%%[[:space:]]*}"
    index=$((index + 1))
    pack_args=(pack --pack-destination "$NPM_OUT")
    if [ -n "$NPM_REGISTRY" ]; then
      pack_args+=(--registry "$NPM_REGISTRY")
    fi
    log "npm [$index/$total_npm] npm pack $spec"
    if ! npm "${pack_args[@]}" "$spec" >/dev/null; then
      printf '[export-packages] 错误: npm pack 失败: %s\n' "$spec" >&2
      FAILURES=$((FAILURES + 1))
    fi
  done < "$NPM_LIST_FILE"
else
  log "按 --skip-npm 跳过 npm 导出"
fi

if [ "$SKIP_PIP" = 0 ]; then
  PYTHON_BIN="${PYTHON:-python3}"
  command -v "$PYTHON_BIN" >/dev/null 2>&1 || die "本机没有 $PYTHON_BIN，无法导出 Python wheel（或加 --skip-pip）"
  "$PYTHON_BIN" -m pip --version >/dev/null 2>&1 || die "$PYTHON_BIN -m pip 不可用"
  for req in "${REQ_FILES[@]}"; do
    cp -f "$req" "$PYPI_OUT/requirements-$(basename "$req")"
  done
  if [ "$NATIVE" = 1 ]; then
    host_py="$("$PYTHON_BIN" -c 'import platform; print(platform.python_version())' 2>/dev/null || echo unknown)"
    for req in "${REQ_FILES[@]}"; do
      log "pip: 本机环境 python $host_py <- $req"
      pip_args=(download --dest "$PYPI_OUT" --only-binary=:all: -r "$req")
      if [ -n "${PIP_INDEX_URL:-}" ]; then
        pip_args+=(--index-url "$PIP_INDEX_URL")
      fi
      if ! "$PYTHON_BIN" -m pip "${pip_args[@]}"; then
        printf '[export-packages] 错误: pip download 失败（本机 native, %s）\n' "$req" >&2
        FAILURES=$((FAILURES + 1))
      fi
    done
  else
    for pyver in "${PY_VERSIONS[@]}"; do
      abi="${ABI:-cp${pyver//./}}"
      for req in "${REQ_FILES[@]}"; do
        log "pip: python $pyver ($IMPLEMENTATION/$abi) $PLATFORM <- $req"
        pip_args=(download --dest "$PYPI_OUT" --only-binary=:all: --platform "$PLATFORM" \
          --implementation "$IMPLEMENTATION" --python-version "$pyver" --abi "$abi" -r "$req")
        if [ -n "${PIP_INDEX_URL:-}" ]; then
          pip_args+=(--index-url "$PIP_INDEX_URL")
        fi
        if ! "$PYTHON_BIN" -m pip "${pip_args[@]}"; then
          printf '[export-packages] 错误: pip download 失败（python %s, %s）\n' "$pyver" "$req" >&2
          FAILURES=$((FAILURES + 1))
        fi
      done
    done
  fi
else
  log "按 --skip-pip 跳过 Python wheel 导出"
fi

write_sums() {
  local dir="$1"
  local ext="$2"
  local files=()
  local names=()
  local f
  shopt -s nullglob
  files=("$dir"/*."$ext")
  if [ "${#files[@]}" -eq 0 ]; then
    rm -f "$dir/SHA256SUMS"
    return 0
  fi
  for f in "${files[@]}"; do
    names+=("${f##*/}")
  done
  (
    cd "$dir"
    if command -v sha256sum >/dev/null 2>&1; then
      sha256sum "${names[@]}" | sort -k2 > SHA256SUMS
    else
      shasum -a 256 "${names[@]}" | sort -k2 > SHA256SUMS
    fi
  )
}
write_sums "$NPM_OUT" tgz
write_sums "$PYPI_OUT" whl

npm_count="$(find "$NPM_OUT" -maxdepth 1 -type f -name '*.tgz' | wc -l | tr -d ' ')"
wheel_count="$(find "$PYPI_OUT" -maxdepth 1 -type f -name '*.whl' | wc -l | tr -d ' ')"
{
  echo "exported_at: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if [ "$NATIVE" = 1 ]; then
    echo "platform: native"
    echo "implementation: native"
    echo "python_versions: host"
  else
    echo "platform: $PLATFORM"
    echo "implementation: $IMPLEMENTATION"
    echo "python_versions: ${PY_VERSIONS[*]}"
  fi
  echo "npm_source: ${NPM_LOCK:-${NPM_LIST:-skipped}}"
  echo "npm_registry: ${NPM_REGISTRY:-default}"
  echo "npm_tarballs: $npm_count"
  echo "pypi_wheels: $wheel_count"
  echo "failures: $FAILURES"
} > "$OUT_DIR/MANIFEST.txt"

log "导出完成: $OUT_DIR（npm tarball $npm_count 个，wheel $wheel_count 个，失败 $FAILURES 个）"
if [ "$FAILURES" -ne 0 ]; then
  die "有 $FAILURES 个包导出失败；请根据上方日志补齐后重新运行（已成功的 tarball/wheel 会保留）"
fi
log "下一步：把整个 $OUT_DIR 目录与镜像 tar 一起拷入内网，运行 offline/import-packages.sh"
