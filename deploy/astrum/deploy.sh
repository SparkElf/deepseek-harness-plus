#!/usr/bin/env bash
# Astrum 内网部署脚本（HTTP only，复用现有 PostgreSQL 16+）
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
IMAGE="${ASTRUM_IMAGE:-docker.io/globalartltd/astrum-repository:latest}"
CONTAINER="astrum"
PORT="8081"
DATA_DIR="/data/astrum"
PG_URL=""
HOST=""
LOCAL=0
IMAGE_TAR=""
WAIT_SECONDS="180"

log() { printf '[astrum-deploy] %s\n' "$*" >&2; }
die() { printf '[astrum-deploy] 错误: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
用法:
  deploy.sh --host user@host --pg-url postgres://USER:PASS@PG_HOST:5432/DB [选项]
  deploy.sh --local --pg-url postgres://USER:PASS@PG_HOST:5432/DB [选项]

参数:
  --pg-url URL         必需。已有 PostgreSQL 16+ 的连接串（库内会自动建 astrum schema）
  --host user@host     通过 SSH 部署到目标主机（与 --local 二选一）
  --local              在本机部署（不经过 SSH）
  --port PORT          对外 HTTP 端口，默认 8081（容器内固定 8081）
  --data-dir DIR       目标机数据目录，默认 /data/astrum（容器内挂载到 /astrum-data）
  --image-tar PATH     本机上的离线镜像 tar（docker save 产物）。不传时自动找
                       ./image/astrum-repository.tar；找不到则仅当目标机已有镜像时继续
  --wait-seconds N     等待就绪的最长秒数，默认 180
  -h, --help           显示本帮助

环境变量:
  ASTRUM_IMAGE         覆盖镜像名，默认 docker.io/globalartltd/astrum-repository:latest

说明:
  - 只使用 HTTP，不配置 TLS；--port 会被 Docker 绑定到所有网卡。
  - 重复执行幂等：数据目录与数据库保留；参数/镜像变化时重建容器，否则保留现有容器。
  - 首次启动的 admin 密码在容器的 /astrum-data/admin.password，脚本会打印；首次改密后文件自动删除。
EOF
}

# 解析参数，同时支持 --opt value 和 --opt=value。
while [ $# -gt 0 ]; do
  case "$1" in
    --host)
      [ $# -ge 2 ] || die "--host 需要一个值"
      HOST="$2"; shift 2 ;;
    --host=*)
      HOST="${1#*=}"; shift ;;
    --pg-url)
      [ $# -ge 2 ] || die "--pg-url 需要一个值"
      PG_URL="$2"; shift 2 ;;
    --pg-url=*)
      PG_URL="${1#*=}"; shift ;;
    --port)
      [ $# -ge 2 ] || die "--port 需要一个值"
      PORT="$2"; shift 2 ;;
    --port=*)
      PORT="${1#*=}"; shift ;;
    --data-dir)
      [ $# -ge 2 ] || die "--data-dir 需要一个值"
      DATA_DIR="$2"; shift 2 ;;
    --data-dir=*)
      DATA_DIR="${1#*=}"; shift ;;
    --image-tar)
      [ $# -ge 2 ] || die "--image-tar 需要一个值"
      IMAGE_TAR="$2"; shift 2 ;;
    --image-tar=*)
      IMAGE_TAR="${1#*=}"; shift ;;
    --wait-seconds)
      [ $# -ge 2 ] || die "--wait-seconds 需要一个值"
      WAIT_SECONDS="$2"; shift 2 ;;
    --wait-seconds=*)
      WAIT_SECONDS="${1#*=}"; shift ;;
    --local)
      LOCAL=1; shift ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      die "未知参数: $1（--help 查看用法）" ;;
  esac
done

[ -n "$PG_URL" ] || die "缺少 --pg-url"
if [ "$LOCAL" != 1 ] && [ -z "$HOST" ]; then
  die "缺少 --host user@host（或加 --local 在本机部署）"
fi
if [ "$LOCAL" = 1 ] && [ -n "$HOST" ]; then
  die "--local 与 --host 不能同时使用"
fi
case "$PORT" in
  ''|*[!0-9]*) die "--port 必须是数字: $PORT" ;;
esac
if [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
  die "--port 超出范围: $PORT"
fi
case "$WAIT_SECONDS" in
  ''|*[!0-9]*) die "--wait-seconds 必须是数字: $WAIT_SECONDS" ;;
esac
case "$DATA_DIR" in
  /*) ;;
  *) die "--data-dir 必须是绝对路径: $DATA_DIR" ;;
esac
case "$PG_URL" in
  postgres://*|postgresql://*) ;;
  *) die "--pg-url 必须以 postgres:// 或 postgresql:// 开头（密码中的特殊字符需 URL 编码）" ;;
esac

# 找离线镜像 tar。
if [ -z "$IMAGE_TAR" ]; then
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
if [ -n "$IMAGE_TAR" ]; then
  [ -f "$IMAGE_TAR" ] || die "镜像 tar 不存在: $IMAGE_TAR"
  IMAGE_TAR="$(cd "$(dirname "$IMAGE_TAR")" && pwd)/$(basename "$IMAGE_TAR")"
fi

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    die "本机缺少 sha256sum/shasum，无法校验镜像 tar"
  fi
}

IMAGE_SHA=""
if [ -n "$IMAGE_TAR" ]; then
  IMAGE_SHA="$(sha256_of "$IMAGE_TAR")"
fi

if [ "$LOCAL" = 1 ]; then
  TARGET_DESC="本机"
  PUBLIC_HOST="localhost"
else
  TARGET_DESC="$HOST"
  PUBLIC_HOST="${HOST#*@}"
fi

run_target_script() {
  local script="$1"
  if [ "$LOCAL" = 1 ]; then
    bash -s <<<"$script"
  else
    ssh "$HOST" bash -s <<<"$script"
  fi
}

log "目标: $TARGET_DESC；镜像: $IMAGE"
log "HTTP 端口: $PORT；数据目录: $DATA_DIR"

# 1) 目标机预检 + 镜像状态。
PREFLIGHT_SCRIPT="$(cat <<EOF
set -u
command -v docker >/dev/null 2>&1 || { echo NO_DOCKER; exit 0; }
if docker image inspect $(printf '%q' "$IMAGE") >/dev/null 2>&1; then
  echo IMAGE=present
else
  echo IMAGE=missing
fi
if [ -f $(printf '%q' "$DATA_DIR/.astrum-image.sha256") ]; then
  printf 'MARKER='
  head -n 1 $(printf '%q' "$DATA_DIR/.astrum-image.sha256") 2>/dev/null | tr -d '\r\n'
  printf '\n'
else
  echo MARKER=
fi
EOF
)"
if ! preflight_out="$(run_target_script "$PREFLIGHT_SCRIPT")"; then
  die "无法连接目标主机或执行预检命令: $TARGET_DESC"
fi
case "$preflight_out" in
  *NO_DOCKER*) die "目标主机没有可用的 docker 命令（或当前用户无权执行 docker）" ;;
esac
image_state="$(printf '%s\n' "$preflight_out" | sed -n 's/^IMAGE=//p' | head -n 1)"
marker_sha="$(printf '%s\n' "$preflight_out" | sed -n 's/^MARKER=//p' | head -n 1)"

# 2) 载入或拉取镜像。
if [ -n "$IMAGE_TAR" ]; then
  if [ "$image_state" != "present" ] || [ "$marker_sha" != "$IMAGE_SHA" ]; then
    log "加载镜像 tar: $IMAGE_TAR（sha256 ${IMAGE_SHA:0:12}…）"
    if [ "$LOCAL" = 1 ]; then
      docker load -i "$IMAGE_TAR" || die "本机 docker load 失败: $IMAGE_TAR"
    else
      ssh "$HOST" docker load < "$IMAGE_TAR" || die "远端 docker load 失败（请确认 SSH 用户可执行 docker）"
    fi
  else
    log "目标机已有同一镜像 tar（sha256 一致），跳过 docker load"
  fi
elif [ "$image_state" != "present" ]; then
  log "未提供 --image-tar 且目标机没有镜像，尝试 docker pull $IMAGE（仅外网可用）"
  if ! run_target_script "set -e; docker pull $(printf '%q' "$IMAGE")"; then
    die "拉取镜像失败；内网环境请在包内准备 image/astrum-repository.tar 并传 --image-tar"
  fi
else
  log "目标机已有镜像，跳过加载"
fi

# 3) 生成并在目标机执行部署脚本（变量用 %q 写入，避免通过命令行传数据库密码）。
TMP_SCRIPT="$(mktemp "${TMPDIR:-/tmp}/astrum-deploy.XXXXXX.sh")"
trap 'rm -f "$TMP_SCRIPT"' EXIT
{
  printf 'set -euo pipefail\n'
  printf 'PORT=%q\n' "$PORT"
  printf 'DATA_DIR=%q\n' "$DATA_DIR"
  printf 'IMAGE=%q\n' "$IMAGE"
  printf 'PG_URL=%q\n' "$PG_URL"
  printf 'CONTAINER=%q\n' "$CONTAINER"
  printf 'IMAGE_SHA=%q\n' "$IMAGE_SHA"
  printf 'WAIT_SECONDS=%q\n' "$WAIT_SECONDS"
  printf 'PUBLIC_HOST=%q\n' "$PUBLIC_HOST"
  cat <<'REMOTE_BODY'
log() { printf '[astrum-deploy] %s\n' "$*" >&2; }
die() { printf '[astrum-deploy] 错误: %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "目标主机没有 docker 命令"
docker image inspect "$IMAGE" >/dev/null 2>&1 || die "镜像 $IMAGE 不存在；请提供 --image-tar 或允许外网拉取"

ENV_FILE=""
cleanup_env() {
  if [ -n "${ENV_FILE:-}" ] && [ -f "$ENV_FILE" ]; then
    rm -f "$ENV_FILE"
  fi
}
trap cleanup_env EXIT

if [ ! -d "$DATA_DIR" ]; then
  mkdir -p "$DATA_DIR" || die "无法创建数据目录 $DATA_DIR（请确认当前用户有权限，或换一个 --data-dir）"
fi

# 容器内 astrum 进程以 uid/gid 200 运行，数据目录需要归 200:200。
owner="$(stat -c '%u' "$DATA_DIR" 2>/dev/null || stat -f '%u' "$DATA_DIR" 2>/dev/null || true)"
if [ "$owner" != "200" ]; then
  if [ "$(id -u)" = "0" ]; then
    chown 200:200 "$DATA_DIR" || die "无法把 $DATA_DIR 的所有者改为 200:200"
  elif command -v sudo >/dev/null 2>&1 && sudo -n chown 200:200 "$DATA_DIR" 2>/dev/null; then
    :
  else
    die "数据目录 $DATA_DIR 需要归 uid:gid 200:200 所有；请用 root/sudo 执行，或预先执行: chown 200:200 $DATA_DIR"
  fi
fi

# 复用现有 PostgreSQL 16+：尽量预检连接、pg_trgm 与 astrum schema（没有 psql 时交给 Astrum 启动迁移）。
export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-5}"
if command -v psql >/dev/null 2>&1; then
  log "检查 PostgreSQL 连接（psql）"
  if psql -X -v ON_ERROR_STOP=1 -Atq "$PG_URL" -c "SELECT 1" >/dev/null 2>&1; then
    schema="$(psql -X -v ON_ERROR_STOP=1 -Atq "$PG_URL" -c "SELECT 1 FROM information_schema.schemata WHERE schema_name = 'astrum'" 2>/dev/null || true)"
    if [ "$schema" != "1" ]; then
      log "创建 schema astrum"
      psql -X -v ON_ERROR_STOP=1 -q "$PG_URL" -c "CREATE SCHEMA IF NOT EXISTS astrum" >/dev/null \
        || die "无法创建 schema astrum；请确保数据库用户是该库属主或有 CREATE 权限，或预先由 DBA 创建 schema astrum 并授予该用户所有权"
    fi
    ext_schema="$(psql -X -v ON_ERROR_STOP=1 -Atq "$PG_URL" -c "SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_trgm'" 2>/dev/null || true)"
    if [ -z "$ext_schema" ]; then
      log "pg_trgm 未安装，在 astrum schema 中创建扩展"
      psql -X -v ON_ERROR_STOP=1 -q "$PG_URL" -c "CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA astrum" >/dev/null \
        || die "无法创建 pg_trgm 扩展；请由 DBA 在目标库执行: CREATE SCHEMA IF NOT EXISTS astrum; CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA astrum; 后重试（需要超级用户或数据库属主）"
    elif [ "$ext_schema" != "astrum" ]; then
      die "检测到 pg_trgm 已安装在 schema ${ext_schema}，但 Astrum 3.2.0 迁移的 search_path 只包含 astrum，会导致 gin_trgm_ops 找不到而启动失败。请由 DBA 确认无其他应用依赖后执行: ALTER EXTENSION pg_trgm SET SCHEMA astrum; 再重试"
    fi
  else
    log "警告: 目标机上的 psql 无法连接 --pg-url（可能是主机与容器网络视图不同，例如 host.docker.internal）；跳过预检，交给 Astrum 容器启动时迁移并建 pg_trgm"
  fi
else
  log "提示: 目标机没有 psql，跳过 pg_trgm/schema 预检查；Astrum 首次启动会自动建 schema 并执行 CREATE EXTENSION IF NOT EXISTS pg_trgm（需要数据库用户具备相应权限）"
fi

recreate=0
exists="$(docker ps -a --filter "name=^/${CONTAINER}$" --format '{{.Names}}' 2>/dev/null || true)"
if [ -n "$exists" ]; then
  ctr_running="$(docker inspect -f '{{.State.Running}}' "$CONTAINER")"
  ctr_image="$(docker inspect -f '{{.Image}}' "$CONTAINER")"
  want_image="$(docker image inspect -f '{{.Id}}' "$IMAGE")"
  env_ok=no
  if docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$CONTAINER" | grep -Fxq "ASTRUM_DATABASE_URL=$PG_URL"; then
    env_ok=yes
  fi
  mount_ok=no
  if docker inspect -f '{{range .Mounts}}{{.Source}}={{.Destination}}{{"\n"}}{{end}}' "$CONTAINER" | grep -Fxq "$DATA_DIR=/astrum-data"; then
    mount_ok=yes
  fi
  port_ok=no
  if docker inspect -f '{{range $p, $conf := .HostConfig.PortBindings}}{{$p}}={{range $conf}}{{.HostPort}}{{end}}{{"\n"}}{{end}}' "$CONTAINER" | grep -Fxq "8081/tcp=$PORT"; then
    port_ok=yes
  fi
  if [ "$ctr_image" = "$want_image" ] && [ "$env_ok" = yes ] && [ "$mount_ok" = yes ] && [ "$port_ok" = yes ]; then
    if [ "$ctr_running" != "true" ]; then
      log "容器 $CONTAINER 配置未变但未运行，启动它"
      docker start "$CONTAINER" >/dev/null || die "docker start $CONTAINER 失败"
    else
      log "容器 $CONTAINER 已在运行且配置未变，保留现有容器"
    fi
  else
    log "容器 $CONTAINER 的镜像/参数有变化，重建容器（数据目录与数据库数据保留）"
    docker rm -f "$CONTAINER" >/dev/null || die "删除旧容器 $CONTAINER 失败"
    recreate=1
  fi
else
  recreate=1
fi

if [ "$recreate" = 1 ]; then
  mount_opts=""
  if command -v getenforce >/dev/null 2>&1 && [ "$(getenforce 2>/dev/null || true)" = "Enforcing" ]; then
    mount_opts=":Z"
  fi
  ENV_FILE="$(mktemp "${TMPDIR:-/tmp}/astrum-env.XXXXXX")"
  chmod 600 "$ENV_FILE"
  printf 'ASTRUM_DATABASE_URL=%s\n' "$PG_URL" > "$ENV_FILE"
  log "创建并启动容器 $CONTAINER（宿主机 $PORT -> 容器 8081，HTTP）"
  docker run -d --name "$CONTAINER" --restart unless-stopped \
    -p "${PORT}:8081" \
    -v "${DATA_DIR}:/astrum-data${mount_opts}" \
    --add-host=host.docker.internal:host-gateway \
    --env-file "$ENV_FILE" \
    "$IMAGE" >/dev/null || die "docker run 失败（查看上面的 docker 报错）"
  rm -f "$ENV_FILE"
  ENV_FILE=""
fi

if [ -n "$IMAGE_SHA" ]; then
  printf '%s\n' "$IMAGE_SHA" > "${DATA_DIR}/.astrum-image.sha256" 2>/dev/null || true
fi

log "等待 Astrum 就绪（最多 ${WAIT_SECONDS}s，检查 GET /service/rest/v1/status/writable）"
ready=0
i=0
while [ "$i" -lt "$WAIT_SECONDS" ]; do
  if command -v curl >/dev/null 2>&1; then
    if curl --noproxy '*' -fsS --max-time 3 "http://127.0.0.1:${PORT}/service/rest/v1/status/writable" >/dev/null 2>&1; then
      ready=1
      break
    fi
  elif command -v wget >/dev/null 2>&1; then
    if wget -q -T 3 -O /dev/null "http://127.0.0.1:${PORT}/service/rest/v1/status/writable" >/dev/null 2>&1; then
      ready=1
      break
    fi
  elif docker exec "$CONTAINER" astrum check >/dev/null 2>&1; then
    ready=1
    break
  fi
  if [ "$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null || echo false)" != "true" ]; then
    break
  fi
  restarts="$(docker inspect -f '{{.RestartCount}}' "$CONTAINER" 2>/dev/null || echo 0)"
  if [ "${restarts:-0}" -ge 5 ] 2>/dev/null; then
    log "容器已重启 ${restarts} 次仍未就绪，提前结束等待"
    break
  fi
  i=$((i + 1))
  sleep 1
done

if [ "$ready" != 1 ]; then
  printf '%s\n' "---- docker logs --tail 80 $CONTAINER ----" >&2
  docker logs --tail 80 "$CONTAINER" >&2 || true
  printf '%s\n' "----------------------------------------" >&2
  die "Astrum 未能就绪（等待超时或容器反复重启；常见原因: PostgreSQL 连接/权限、pg_trgm 扩展所在 schema、数据目录权限；见上方日志）"
fi

log "健康检查通过: HTTP 200 /service/rest/v1/status/writable"

if docker exec "$CONTAINER" test -f /astrum-data/admin.password >/dev/null 2>&1; then
  admin_password="$(docker exec "$CONTAINER" cat /astrum-data/admin.password | tr -d '\r\n')"
  echo
  echo "================ Astrum 初始管理员密码 ================"
  echo "访问地址: http://${PUBLIC_HOST}:${PORT}"
  echo "用户名:   admin"
  echo "初始密码: ${admin_password}"
  echo "首次登录后必须修改密码；改密后 /astrum-data/admin.password 会被自动删除。"
  echo "======================================================="
else
  echo
  echo "Astrum 已就绪: http://${PUBLIC_HOST}:${PORT}"
  echo "未找到 /astrum-data/admin.password：管理员密码已经修改过（或管理员已初始化），请使用已保存的密码登录。"
fi
REMOTE_BODY
} > "$TMP_SCRIPT"

if [ "$LOCAL" = 1 ]; then
  bash "$TMP_SCRIPT"
else
  ssh "$HOST" bash -s < "$TMP_SCRIPT"
fi
