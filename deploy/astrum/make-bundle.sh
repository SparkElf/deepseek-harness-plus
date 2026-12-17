#!/usr/bin/env bash
# 把 deploy/astrum 下的脚本、compose、文档与本地镜像 tar 打成单个离线部署压缩包。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VERSION="${VERSION:-}"
OUTPUT_DIR="$SCRIPT_DIR/dist"
IMAGE_TAR=""
SEED_DIR=""
NO_IMAGE=0
IMAGE="${ASTRUM_IMAGE:-docker.io/globalartltd/astrum-repository:latest}"

log() { printf '[make-bundle] %s\n' "$*" >&2; }
die() { printf '[make-bundle] 错误: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
用法:
  make-bundle.sh [--version VERSION] [--image-tar PATH] [--seed-dir DIR] [--output-dir DIR] [--no-image]

参数:
  --version VERSION    压缩包版本号，默认取环境变量 VERSION，否则用当天 UTC 日期 YYYYMMDD
  --image-tar PATH     离线镜像 tar（docker save 或 export-image.sh 的产物）；
                       不传时自动找 ./image/astrum-repository.tar(.gz)
  --seed-dir DIR       可选：已在外网导出的 seed 目录（含 npm/、pypi/），打进压缩包的 seed/
  --output-dir DIR     输出目录，默认 ./dist
  --no-image           即使本地有镜像 tar 也不打进包（只打脚本与文档）
  -h, --help           显示帮助

输出:
  <output-dir>/astrum-deploy-bundle-<version>.tar.gz
  <output-dir>/astrum-deploy-bundle-<version>.tar.gz.sha256
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version)
      [ $# -ge 2 ] || die "--version 需要一个值"
      VERSION="$2"; shift 2 ;;
    --version=*)
      VERSION="${1#*=}"; shift ;;
    --image-tar)
      [ $# -ge 2 ] || die "--image-tar 需要一个值"
      IMAGE_TAR="$2"; shift 2 ;;
    --image-tar=*)
      IMAGE_TAR="${1#*=}"; shift ;;
    --output-dir)
      [ $# -ge 2 ] || die "--output-dir 需要一个值"
      OUTPUT_DIR="$2"; shift 2 ;;
    --output-dir=*)
      OUTPUT_DIR="${1#*=}"; shift ;;
    --seed-dir)
      [ $# -ge 2 ] || die "--seed-dir 需要一个值"
      SEED_DIR="$2"; shift 2 ;;
    --seed-dir=*)
      SEED_DIR="${1#*=}"; shift ;;
    --no-image)
      NO_IMAGE=1; shift ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      die "未知参数: $1（--help 查看用法）" ;;
  esac
done

if [ -z "$VERSION" ]; then
  VERSION="$(date -u +%Y%m%d)"
fi
case "$VERSION" in
  *[!A-Za-z0-9._-]*|'') die "--version 只能包含字母、数字、点、下划线和连字符: $VERSION" ;;
esac

for required in README.zh.md README.md deploy.sh docker-compose.yml .env.example offline/README.md \
  offline/README.zh.md offline/export-image.sh offline/export-packages.sh offline/import-packages.sh \
  offline/manifests/workspace-python-py312-linux.txt offline/manifests/workspace-npm-globals.txt \
  offline/manifests/workspace-npm-lock.txt offline/manifests/workspace-build-binaries.txt \
  offline/manifests/desktop-runtime-binaries.txt \
  offline/manifests/desktop-primary-runtime-win-x64.txt offline/manifests/desktop-primary-runtime-win-x64.json; do
  [ -f "$SCRIPT_DIR/$required" ] || die "缺少文件: $SCRIPT_DIR/$required"
done

if [ "$NO_IMAGE" = 0 ] && [ -z "$IMAGE_TAR" ]; then
  for candidate in \
    "$SCRIPT_DIR/image/astrum-repository.tar" \
    "$SCRIPT_DIR/image/astrum-repository.tar.gz" \
    "$SCRIPT_DIR/astrum-repository.tar" \
    "$SCRIPT_DIR/astrum-repository.tar.gz"; do
    if [ -f "$candidate" ]; then
      IMAGE_TAR="$candidate"
      break
    fi
  done
fi
if [ "$NO_IMAGE" = 0 ] && [ -n "$IMAGE_TAR" ]; then
  [ -f "$IMAGE_TAR" ] || die "镜像 tar 不存在: $IMAGE_TAR"
  IMAGE_TAR="$(cd "$(dirname "$IMAGE_TAR")" && pwd)/$(basename "$IMAGE_TAR")"
fi
if [ "$NO_IMAGE" = 1 ]; then
  IMAGE_TAR=""
fi
if [ -n "$SEED_DIR" ]; then
  [ -d "$SEED_DIR" ] || die "--seed-dir 目录不存在: $SEED_DIR"
  SEED_DIR="$(cd "$SEED_DIR" && pwd)"
fi

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    die "本机缺少 sha256sum/shasum"
  fi
}

mkdir -p "$OUTPUT_DIR"
OUTPUT_DIR="$(cd "$OUTPUT_DIR" && pwd)"
BUNDLE_NAME="astrum-deploy-bundle-${VERSION}"
STAGE="$(mktemp -d "${TMPDIR:-/tmp}/astrum-bundle.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
BUNDLE_DIR="$STAGE/$BUNDLE_NAME"
mkdir -p "$BUNDLE_DIR/offline" "$BUNDLE_DIR/image"

cp "$SCRIPT_DIR/README.zh.md" "$BUNDLE_DIR/"
cp "$SCRIPT_DIR/README.md" "$BUNDLE_DIR/"
cp "$SCRIPT_DIR/docker-compose.yml" "$BUNDLE_DIR/"
cp "$SCRIPT_DIR/.env.example" "$BUNDLE_DIR/"
cp "$SCRIPT_DIR/deploy.sh" "$BUNDLE_DIR/"
cp "$SCRIPT_DIR/offline/README.md" "$BUNDLE_DIR/offline/"
cp "$SCRIPT_DIR/offline/README.zh.md" "$BUNDLE_DIR/offline/"
cp "$SCRIPT_DIR/offline/export-image.sh" "$BUNDLE_DIR/offline/"
cp "$SCRIPT_DIR/offline/export-packages.sh" "$BUNDLE_DIR/offline/"
cp "$SCRIPT_DIR/offline/import-packages.sh" "$BUNDLE_DIR/offline/"
cp "$SCRIPT_DIR/offline/npm-packages.txt.example" "$BUNDLE_DIR/offline/"
cp "$SCRIPT_DIR/offline/requirements.txt.example" "$BUNDLE_DIR/offline/"
cp -R "$SCRIPT_DIR/offline/manifests" "$BUNDLE_DIR/offline/"
if [ -d "$SCRIPT_DIR/binaries" ] && { [ -z "$SEED_DIR" ] || [ ! -d "$SEED_DIR/binaries" ]; }; then
  cp -R "$SCRIPT_DIR/binaries" "$BUNDLE_DIR/binaries"
fi
chmod 755 "$BUNDLE_DIR/deploy.sh" \
  "$BUNDLE_DIR/offline/export-image.sh" \
  "$BUNDLE_DIR/offline/export-packages.sh" \
  "$BUNDLE_DIR/offline/import-packages.sh"
if [ -n "$SEED_DIR" ]; then
  cp -R "$SEED_DIR" "$BUNDLE_DIR/seed"
fi

GIT_COMMIT="$(git -C "$SCRIPT_DIR/../.." rev-parse --short HEAD 2>/dev/null || echo unknown)"
TAR_NAME=""
{
  echo "image: $IMAGE"
  echo "platform: linux/amd64"
  echo "bundle_version: $VERSION"
  echo "bundle_built_at: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "git_commit: $GIT_COMMIT"
  if [ -n "$IMAGE_TAR" ]; then
    TAR_NAME="astrum-repository.tar"
    case "$IMAGE_TAR" in
      *.gz) TAR_NAME="astrum-repository.tar.gz" ;;
    esac
    cp "$IMAGE_TAR" "$BUNDLE_DIR/image/$TAR_NAME"
    TAR_SHA="$(sha256_of "$BUNDLE_DIR/image/$TAR_NAME")"
    echo "image_tar: image/$TAR_NAME"
    echo "image_tar_sha256: $TAR_SHA"
    if command -v docker >/dev/null 2>&1; then
      IMAGE_ID="$(docker image inspect -f '{{.Id}}' "$IMAGE" 2>/dev/null || true)"
      DIGESTS="$(docker image inspect -f '{{join .RepoDigests " "}}' "$IMAGE" 2>/dev/null || true)"
      IMAGE_VERSION="$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.version"}}' "$IMAGE" 2>/dev/null || true)"
      echo "docker_image_id: ${IMAGE_ID:-unknown}"
      echo "docker_repo_digests: ${DIGESTS:-unknown}"
      echo "docker_image_version: ${IMAGE_VERSION:-unknown}"
    fi
  else
    echo "image_tar: none (bundle built without offline image tar)"
  fi
} > "$BUNDLE_DIR/image/IMAGE-INFO.txt"

(
  cd "$BUNDLE_DIR"
  find . -type f ! -name 'SHA256SUMS' -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > SHA256SUMS
)

OUT_FILE="$OUTPUT_DIR/${BUNDLE_NAME}.tar.gz"
TMP_OUT="${OUT_FILE}.tmp.$$"
trap 'rm -rf "$STAGE"; rm -f "$TMP_OUT"' EXIT
log "打包 $BUNDLE_NAME -> $OUT_FILE"
tar -czf "$TMP_OUT" -C "$STAGE" "$BUNDLE_NAME"
mv -f "$TMP_OUT" "$OUT_FILE"
OUT_SHA="$(sha256_of "$OUT_FILE")"
printf '%s  %s\n' "$OUT_SHA" "$(basename "$OUT_FILE")" > "${OUT_FILE}.sha256"

log "完成: $OUT_FILE ($(du -h "$OUT_FILE" | awk '{print $1}'))"
log "sha256: $OUT_SHA"
if [ -n "$IMAGE_TAR" ]; then
  log "已打入镜像 tar: image/$TAR_NAME"
else
  log "提示: 本包未包含离线镜像 tar；内网使用前需另行准备 image/astrum-repository.tar"
fi
if [ -n "$SEED_DIR" ]; then
  log "已打入依赖 seed 目录（见包内 seed/）"
else
  log "提示: 本包未包含离线包 payload；已带真实依赖清单 offline/manifests/，可用 export-packages.sh 导出后通过 --seed-dir 重打包"
fi
