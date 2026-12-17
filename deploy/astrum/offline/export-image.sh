#!/usr/bin/env bash
# 在可访问外网的机器上拉取 Astrum 镜像并导出为 docker load 可用的 tar。
# 支持 docker save（默认）与 skopeo copy。
set -euo pipefail

IMAGE="${ASTRUM_IMAGE:-docker.io/globalartltd/astrum-repository:latest}"
OUTPUT="astrum-repository.tar"
ENGINE="auto"

log() { printf '[export-image] %s\n' "$*" >&2; }
die() { printf '[export-image] 错误: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
用法:
  export-image.sh [--output PATH] [--image REF] [--engine auto|docker|skopeo]

参数:
  --output PATH       输出 tar 路径，默认 ./astrum-repository.tar
  --image REF         镜像引用，默认 docker.io/globalartltd/astrum-repository:latest
                      （也可用环境变量 ASTRUM_IMAGE 覆盖）
  --engine ENGINE     auto（默认：有 docker 用 docker，否则用 skopeo）、docker 或 skopeo
  -h, --help          显示帮助

输出:
  <output>            离线镜像 tar（linux/amd64）
  <output>.sha256     tar 的 SHA-256 校验值
  image-info.txt      镜像引用、镜像 Id/RepoDigest、导出时间与 tar 校验值
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --output|-o)
      [ $# -ge 2 ] || die "--output 需要一个值"
      OUTPUT="$2"; shift 2 ;;
    --output=*)
      OUTPUT="${1#*=}"; shift ;;
    --image)
      [ $# -ge 2 ] || die "--image 需要一个值"
      IMAGE="$2"; shift 2 ;;
    --image=*)
      IMAGE="${1#*=}"; shift ;;
    --engine)
      [ $# -ge 2 ] || die "--engine 需要一个值"
      ENGINE="$2"; shift 2 ;;
    --engine=*)
      ENGINE="${1#*=}"; shift ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      die "未知参数: $1（--help 查看用法）" ;;
  esac
done

case "$ENGINE" in
  auto|docker|skopeo) ;;
  *) die "--engine 只能是 auto、docker 或 skopeo" ;;
esac
if [ "$ENGINE" = "auto" ]; then
  if command -v docker >/dev/null 2>&1; then
    ENGINE="docker"
  elif command -v skopeo >/dev/null 2>&1; then
    ENGINE="skopeo"
  else
    die "本机既没有 docker 也没有 skopeo；请先安装其一，或在外网机器上手工 docker pull/save"
  fi
fi

if [ "$ENGINE" = "docker" ] && ! command -v docker >/dev/null 2>&1; then
  die "指定了 --engine docker，但本机没有 docker 命令"
fi
if [ "$ENGINE" = "skopeo" ] && ! command -v skopeo >/dev/null 2>&1; then
  die "指定了 --engine skopeo，但本机没有 skopeo 命令"
fi

mkdir -p "$(dirname "$OUTPUT")"
OUTPUT_DIR="$(cd "$(dirname "$OUTPUT")" && pwd)"
OUTPUT_FILE="$OUTPUT_DIR/$(basename "$OUTPUT")"
TMP_OUT="${OUTPUT_FILE}.tmp.$$"
trap 'rm -f "$TMP_OUT"' EXIT

meta_image_id="unknown"
meta_digests=""
if [ "$ENGINE" = "docker" ]; then
  log "拉取镜像 $IMAGE（linux/amd64）"
  docker pull --platform linux/amd64 "$IMAGE" >&2
  meta_image_id="$(docker image inspect -f '{{.Id}}' "$IMAGE")"
  meta_digests="$(docker image inspect -f '{{join .RepoDigests " "}}' "$IMAGE" 2>/dev/null || true)"
  log "导出镜像 tar -> $OUTPUT_FILE"
  docker save -o "$TMP_OUT" "$IMAGE"
else
  log "用 skopeo 拉取并导出 $IMAGE（linux/amd64）-> $OUTPUT_FILE"
  skopeo copy --override-os linux --override-arch amd64 \
    "docker://$IMAGE" "docker-archive:${TMP_OUT}:${IMAGE}" >&2
fi

mv -f "$TMP_OUT" "$OUTPUT_FILE"
chmod 644 "$OUTPUT_FILE"

if command -v sha256sum >/dev/null 2>&1; then
  OUT_SHA="$(sha256sum "$OUTPUT_FILE" | awk '{print $1}')"
else
  OUT_SHA="$(shasum -a 256 "$OUTPUT_FILE" | awk '{print $1}')"
fi
printf '%s  %s\n' "$OUT_SHA" "$(basename "$OUTPUT_FILE")" > "${OUTPUT_FILE}.sha256"
chmod 644 "${OUTPUT_FILE}.sha256"

cat > "${OUTPUT_DIR}/image-info.txt" <<EOF
image: ${IMAGE}
platform: linux/amd64
image_id: ${meta_image_id}
repo_digests: ${meta_digests}
exported_at: $(date -u +%Y-%m-%dT%H:%M:%SZ)
exported_by: export-image.sh (${ENGINE})
tar_sha256: ${OUT_SHA}
EOF
chmod 644 "${OUTPUT_DIR}/image-info.txt"

log "完成: $OUTPUT_FILE ($(du -h "$OUTPUT_FILE" | awk '{print $1}'))"
log "sha256: $OUT_SHA"
log "校验文件: ${OUTPUT_FILE}.sha256；镜像信息: ${OUTPUT_DIR}/image-info.txt"
