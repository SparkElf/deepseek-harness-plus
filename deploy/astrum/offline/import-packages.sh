#!/usr/bin/env bash
# 把外网导出的 seed 目录（npm/*.tgz、pypi/*.whl、binaries/*）灌入内网 Astrum Repository 的
# npm/PyPI hosted 仓库与 raw hosted 仓库（二进制/安装器走 raw，随路径 /downloads/ 存放）。
# 仅依赖 bash + curl。
set -euo pipefail

BASE_URL=""
AUTH_USER="admin"
PASSWORD=""
PASSWORD_FILE=""
SEED_DIR=""
NPM_REPO="npm-hosted"
PYPI_REPO="pypi-hosted"
NPM_GROUP="npm-group"
PYPI_GROUP="pypi-group"
RAW_REPO="raw-hosted"
ENABLE_ANONYMOUS=0

log() { printf '[import-packages] %s\n' "$*" >&2; }
die() { printf '[import-packages] 错误: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
用法:
  import-packages.sh --url http://<host>:8081 --seed-dir ./seed --password-file ./admin.pass [选项]

参数:
  --url URL                 必需。Astrum 的 HTTP 地址，例如 http://10.0.0.20:8081
  --seed-dir DIR            必需。seed 目录（含 npm/*.tgz、pypi/*.whl；可选 binaries/*）
  --user USER               登录用户名，默认 admin
  --password-file FILE      从文件读取密码（推荐，避免出现在进程列表/历史）
  --password PASS           直接传密码（也可用环境变量 ASTRUM_PASSWORD）
  --npm-repo NAME           npm hosted 仓库名，默认 npm-hosted
  --pypi-repo NAME          PyPI hosted 仓库名，默认 pypi-hosted
  --npm-group NAME          npm group 仓库名，默认 npm-group
  --pypi-group NAME         PyPI group 仓库名，默认 pypi-group
  --raw-repo NAME           raw hosted 仓库名（二进制/安装器，如 egoliteSetup.exe），默认 raw-hosted
  --enable-anonymous        灌包后开启匿名读（等价于在界面 Settings → Security →
                            Anonymous Access 打开；会允许内网匿名 browse/read/search）
  -h, --help                显示帮助

说明:
  - 自动创建 hosted 仓库（writePolicy=ALLOW，可重复导入覆盖同一版本）与对应 group 仓库；
    已存在的仓库保持原样。
  - 上传使用 Astrum 官方 REST 接口 POST /service/rest/v1/components?repository=<name>，
    npm 文件字段为 npm.asset，Python 文件字段为 pypi.asset；
    seed/binaries/ 下的文件上传到 raw-hosted 的 /downloads/ 目录
    （下载地址 http://<host>:8081/repository/raw-hosted/downloads/<文件名>）。
  - 默认不开启匿名访问（Astrum 默认要求登录）；可显式加 --enable-anonymous，或稍后在界面
    创建只读账号/令牌。详见 README.zh.md 的客户端配置一节。
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --url)
      [ $# -ge 2 ] || die "--url 需要一个值"
      BASE_URL="$2"; shift 2 ;;
    --url=*)
      BASE_URL="${1#*=}"; shift ;;
    --user)
      [ $# -ge 2 ] || die "--user 需要一个值"
      AUTH_USER="$2"; shift 2 ;;
    --user=*)
      AUTH_USER="${1#*=}"; shift ;;
    --password)
      [ $# -ge 2 ] || die "--password 需要一个值"
      PASSWORD="$2"; shift 2 ;;
    --password=*)
      PASSWORD="${1#*=}"; shift ;;
    --password-file)
      [ $# -ge 2 ] || die "--password-file 需要一个值"
      PASSWORD_FILE="$2"; shift 2 ;;
    --password-file=*)
      PASSWORD_FILE="${1#*=}"; shift ;;
    --seed-dir)
      [ $# -ge 2 ] || die "--seed-dir 需要一个值"
      SEED_DIR="$2"; shift 2 ;;
    --seed-dir=*)
      SEED_DIR="${1#*=}"; shift ;;
    --npm-repo)
      [ $# -ge 2 ] || die "--npm-repo 需要一个值"
      NPM_REPO="$2"; shift 2 ;;
    --npm-repo=*)
      NPM_REPO="${1#*=}"; shift ;;
    --pypi-repo)
      [ $# -ge 2 ] || die "--pypi-repo 需要一个值"
      PYPI_REPO="$2"; shift 2 ;;
    --pypi-repo=*)
      PYPI_REPO="${1#*=}"; shift ;;
    --npm-group)
      [ $# -ge 2 ] || die "--npm-group 需要一个值"
      NPM_GROUP="$2"; shift 2 ;;
    --npm-group=*)
      NPM_GROUP="${1#*=}"; shift ;;
    --pypi-group)
      [ $# -ge 2 ] || die "--pypi-group 需要一个值"
      PYPI_GROUP="$2"; shift 2 ;;
    --pypi-group=*)
      PYPI_GROUP="${1#*=}"; shift ;;
    --raw-repo)
      [ $# -ge 2 ] || die "--raw-repo 需要一个值"
      RAW_REPO="$2"; shift 2 ;;
    --raw-repo=*)
      RAW_REPO="${1#*=}"; shift ;;
    --enable-anonymous)
      ENABLE_ANONYMOUS=1; shift ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      die "未知参数: $1（--help 查看用法）" ;;
  esac
done

[ -n "$BASE_URL" ] || die "缺少 --url"
[ -n "$SEED_DIR" ] || die "缺少 --seed-dir"
[ -d "$SEED_DIR" ] || die "seed 目录不存在: $SEED_DIR"
case "$BASE_URL" in
  http://*|https://*) ;;
  *) die "--url 必须以 http:// 或 https:// 开头（设计上内网只用 HTTP）" ;;
esac
BASE_URL="${BASE_URL%/}"

if [ -n "$PASSWORD_FILE" ]; then
  [ -f "$PASSWORD_FILE" ] || die "密码文件不存在: $PASSWORD_FILE"
  PASSWORD="$(cat "$PASSWORD_FILE")"
fi
if [ -z "$PASSWORD" ] && [ -n "${ASTRUM_PASSWORD:-}" ]; then
  PASSWORD="$ASTRUM_PASSWORD"
fi
[ -n "$PASSWORD" ] || die "缺少密码：请用 --password-file FILE、--password PASS 或环境变量 ASTRUM_PASSWORD"
[ -n "$AUTH_USER" ] || die "--user 不能为空"

for name in "$NPM_REPO" "$PYPI_REPO" "$NPM_GROUP" "$PYPI_GROUP" "$RAW_REPO"; do
  case "$name" in
    [A-Za-z0-9]*)
      case "$name" in
        *[!A-Za-z0-9._-]*) die "仓库名只能包含字母、数字、-、_、. 且不能以 _ 或 . 开头: $name" ;;
      esac ;;
    *) die "仓库名只能包含字母、数字、-、_、. 且不能以 _ 或 . 开头: $name" ;;
  esac
done
for other in "$PYPI_REPO" "$NPM_GROUP" "$PYPI_GROUP" "$RAW_REPO"; do
  [ "$NPM_REPO" != "$other" ] || die "仓库名不能重复: $NPM_REPO"
done
for other in "$NPM_GROUP" "$PYPI_GROUP" "$RAW_REPO"; do
  [ "$PYPI_REPO" != "$other" ] || die "仓库名不能重复: $PYPI_REPO"
done
for other in "$PYPI_GROUP" "$RAW_REPO"; do
  [ "$NPM_GROUP" != "$other" ] || die "仓库名不能重复: $NPM_GROUP"
done
if [ "$PYPI_GROUP" = "$RAW_REPO" ]; then
  die "仓库名不能重复: $PYPI_GROUP"
fi

command -v curl >/dev/null 2>&1 || die "本机没有 curl 命令"

RESP_FILE="$(mktemp "${TMPDIR:-/tmp}/astrum-import-resp.XXXXXX")"
trap 'rm -f "$RESP_FILE"' EXIT

log "检查 Astrum 是否就绪: $BASE_URL"
status="$(curl --noproxy '*' -sS --connect-timeout 10 -o /dev/null -w '%{http_code}' "$BASE_URL/service/rest/v1/status/writable" || true)"
[ "$status" = "200" ] || die "Astrum 未就绪（GET $BASE_URL/service/rest/v1/status/writable 返回 HTTP ${status:-000}）"

api_code() {
  local method="$1" path="$2" data="${3:-}"
  if [ -n "$data" ]; then
    curl --noproxy '*' -sS --connect-timeout 10 -o "$RESP_FILE" -w '%{http_code}' \
      -u "$AUTH_USER:$PASSWORD" -H 'Content-Type: application/json' \
      -X "$method" --data "$data" "$BASE_URL$path" || true
  else
    curl --noproxy '*' -sS --connect-timeout 10 -o "$RESP_FILE" -w '%{http_code}' \
      -u "$AUTH_USER:$PASSWORD" -X "$method" "$BASE_URL$path" || true
  fi
}

ensure_repo() {
  local format="$1" kind="$2" name="$3" body="$4" code
  code="$(api_code GET "/service/rest/v1/repositories/$format/$kind/$name")"
  case "$code" in
    200)
      log "仓库已存在: $name（$format/$kind）"
      return 0 ;;
    404)
      ;;
    401)
      die "登录失败（HTTP 401）：请检查 --user 与密码" ;;
    *)
      die "检查仓库 $name 失败：HTTP $code $(cat "$RESP_FILE" 2>/dev/null || true)" ;;
  esac
  code="$(api_code POST "/service/rest/v1/repositories/$format/$kind" "$body")"
  case "$code" in
    200|201|204)
      log "已创建仓库: $name（$format/$kind）" ;;
    *)
      if grep -qiE 'exists|conflict|already' "$RESP_FILE" 2>/dev/null; then
        log "仓库已存在: $name（$format/$kind）"
      else
        die "创建仓库 $name 失败：HTTP $code $(cat "$RESP_FILE" 2>/dev/null || true)"
      fi ;;
  esac
}

ensure_repo npm hosted "$NPM_REPO" \
  "{\"name\":\"$NPM_REPO\",\"online\":true,\"storage\":{\"blobStoreName\":\"default\",\"strictContentTypeValidation\":true,\"writePolicy\":\"ALLOW\"}}"
ensure_repo npm group "$NPM_GROUP" \
  "{\"name\":\"$NPM_GROUP\",\"online\":true,\"storage\":{\"blobStoreName\":\"default\",\"strictContentTypeValidation\":true},\"group\":{\"memberNames\":[\"$NPM_REPO\"]}}"
ensure_repo pypi hosted "$PYPI_REPO" \
  "{\"name\":\"$PYPI_REPO\",\"online\":true,\"storage\":{\"blobStoreName\":\"default\",\"strictContentTypeValidation\":true,\"writePolicy\":\"ALLOW\"}}"
ensure_repo pypi group "$PYPI_GROUP" \
  "{\"name\":\"$PYPI_GROUP\",\"online\":true,\"storage\":{\"blobStoreName\":\"default\",\"strictContentTypeValidation\":true},\"group\":{\"memberNames\":[\"$PYPI_REPO\"]}}"
ensure_repo raw hosted "$RAW_REPO" \
  "{\"name\":\"$RAW_REPO\",\"online\":true,\"storage\":{\"blobStoreName\":\"default\",\"strictContentTypeValidation\":false,\"writePolicy\":\"ALLOW\"},\"raw\":{\"contentDisposition\":\"ATTACHMENT\"}}"

UPLOADED=0
SKIPPED=0
FAILURES=0

upload_one() {
  local repo="$1" field="$2" file="$3" code
  code="$(curl --noproxy '*' -sS --connect-timeout 10 -o "$RESP_FILE" -w '%{http_code}' \
    -u "$AUTH_USER:$PASSWORD" \
    -F "${field}=@${file}" \
    "$BASE_URL/service/rest/v1/components?repository=$repo" || true)"
  case "$code" in
    200|201|204)
      UPLOADED=$((UPLOADED + 1)) ;;
    400|409)
      if grep -qiE 'already published|already exists|conflict|redeploy' "$RESP_FILE" 2>/dev/null; then
        SKIPPED=$((SKIPPED + 1))
      else
        printf '[import-packages] 错误: 上传失败 %s -> %s: HTTP %s %s\n' "$file" "$repo" "$code" "$(cat "$RESP_FILE" 2>/dev/null || true)" >&2
        FAILURES=$((FAILURES + 1))
      fi ;;
    *)
      printf '[import-packages] 错误: 上传失败 %s -> %s: HTTP %s %s\n' "$file" "$repo" "$code" "$(cat "$RESP_FILE" 2>/dev/null || true)" >&2
      FAILURES=$((FAILURES + 1)) ;;
  esac
}

shopt -s nullglob
npm_files=("$SEED_DIR"/npm/*.tgz)
if [ "${#npm_files[@]}" -eq 0 ]; then
  log "提示: $SEED_DIR/npm 下没有 .tgz 文件"
else
  log "上传 npm tarball ${#npm_files[@]} 个 -> $NPM_REPO"
  for f in "${npm_files[@]}"; do
    log "  npm: $(basename "$f")"
    upload_one "$NPM_REPO" npm.asset "$f"
  done
fi

pypi_files=("$SEED_DIR"/pypi/*.whl "$SEED_DIR"/pypi/*.tar.gz "$SEED_DIR"/pypi/*.zip)
if [ "${#pypi_files[@]}" -eq 0 ]; then
  log "提示: $SEED_DIR/pypi 下没有 .whl/.tar.gz/.zip 文件"
else
  log "上传 Python 包 ${#pypi_files[@]} 个 -> $PYPI_REPO"
  for f in "${pypi_files[@]}"; do
    log "  pypi: $(basename "$f")"
    upload_one "$PYPI_REPO" pypi.asset "$f"
  done
fi

upload_binary() {
  local file="$1" name="$2" code
  code="$(curl --noproxy '*' -sS --connect-timeout 10 -o "$RESP_FILE" -w '%{http_code}' \
    -u "$AUTH_USER:$PASSWORD" \
    -F "raw.directory=/downloads" \
    -F "raw.asset1=@${file}" \
    -F "raw.asset1.filename=${name}" \
    "$BASE_URL/service/rest/v1/components?repository=$RAW_REPO" || true)"
  case "$code" in
    200|201|204)
      UPLOADED=$((UPLOADED + 1)) ;;
    400|409)
      if grep -qiE 'already exists|conflict|redeploy' "$RESP_FILE" 2>/dev/null; then
        SKIPPED=$((SKIPPED + 1))
      else
        printf '[import-packages] 错误: 上传二进制失败 %s: HTTP %s %s\n' "$name" "$code" "$(cat "$RESP_FILE" 2>/dev/null || true)" >&2
        FAILURES=$((FAILURES + 1))
      fi ;;
    *)
      printf '[import-packages] 错误: 上传二进制失败 %s: HTTP %s %s\n' "$name" "$code" "$(cat "$RESP_FILE" 2>/dev/null || true)" >&2
      FAILURES=$((FAILURES + 1)) ;;
  esac
}

BINARY_DIR=""
if [ -d "$SEED_DIR/binaries" ]; then
  BINARY_DIR="$SEED_DIR/binaries"
elif [ -d "$(dirname "$SEED_DIR")/binaries" ]; then
  BINARY_DIR="$(dirname "$SEED_DIR")/binaries"
fi
shopt -s nullglob
binary_files=()
if [ -n "$BINARY_DIR" ]; then
  binary_files=("$BINARY_DIR"/*)
fi
binary_count=0
for f in "${binary_files[@]}"; do
  [ -f "$f" ] || continue
  case "$(basename "$f")" in
    SHA256SUMS|MANIFEST.txt|README.txt|*.md) continue ;;
  esac
  binary_count=$((binary_count + 1))
done
if [ "$binary_count" -eq 0 ]; then
  log "提示: 未找到 binaries/（$SEED_DIR/binaries 或包根 binaries/；可选放 egoliteSetup.exe 等安装包）"
else
  log "上传二进制/安装包 $binary_count 个 -> $RAW_REPO/downloads/"
  for f in "${binary_files[@]}"; do
    [ -f "$f" ] || continue
    name="$(basename "$f")"
    case "$name" in
      SHA256SUMS|MANIFEST.txt|README.txt|*.md) continue ;;
    esac
    log "  binary: $name"
    upload_binary "$f" "$name"
  done
fi

if [ "$ENABLE_ANONYMOUS" = 1 ]; then
  code="$(api_code PUT "/service/rest/v1/security/anonymous" \
    '{"enabled":true,"userId":"anonymous","realmName":"AstrumAuthorizingRealm"}')"
  [ "$code" = "200" ] || die "开启匿名读失败：HTTP $code $(cat "$RESP_FILE" 2>/dev/null || true)"
  log "已开启匿名读（as-anonymous 角色默认可 browse/read/search 全部仓库）"
fi

log "完成：上传成功 $UPLOADED 个，跳过重复 $SKIPPED 个，失败 $FAILURES 个"
if [ "$FAILURES" -ne 0 ]; then
  die "有 $FAILURES 个文件上传失败（见上方错误）"
fi

cat >&2 <<EOF
[import-packages] 客户端读取地址:
  npm registry: $BASE_URL/repository/$NPM_GROUP/
  PyPI index:   $BASE_URL/repository/$PYPI_GROUP/simple
  binaries:     $BASE_URL/repository/$RAW_REPO/downloads/
EOF
