#!/usr/bin/env bash
# Three-tier kernel-flock + MemAvailable + NODE_OPTIONS + cgroup v2 gate for multi-agent jobs.
#
# Usage:
#   serial-heavy.sh [--light|--medium|--heavy|--no-slot|--auto] <command...>
#   serial-heavy.sh --status
#
# Tiers:
#   --light / --no-slot : up to DSH_LIGHT_SLOTS (default 3) concurrent flock slots,
#                         MemAvailable >= 2.5G, NODE_OPTIONS --max-old-space-size=1536,
#                         cgroup v2 MemoryHigh=2G MemoryMax=3G MemorySwapMax=256M CPUQuota=200%
#   --medium            : up to DSH_MEDIUM_SLOTS (default 2) concurrent flock slots,
#                         MemAvailable >= 4.0G, NODE_OPTIONS --max-old-space-size=3072,
#                         cgroup v2 MemoryHigh=3500M MemoryMax=4500M MemorySwapMax=512M CPUQuota=300%
#   --heavy             : 1 exclusive flock slot ($DSH_HOME/heavy.lock), memory admitted
#                         before locking: MemAvailable >= 4.0G or (SwapFree >= 512M and
#                         avail+SwapFree >= 6.0G); interruptible wait (DSH_WAIT_POLL, 5s),
#                         NODE_OPTIONS --max-old-space-size=4096,
#                         cgroup v2 MemoryHigh=6G MemoryMax=8G MemorySwapMax=1G CPUQuota=400%
#   --auto (default)    : fail-closed classifier; single-project compiles, vitest, and pairing
#                         route to light, pnpm install/tsdown/multi-project compiles route to medium,
#                         aggregate typecheck/full builds/lint/coverage/docker/unknown route to heavy.
#
# Aggregate gates (doc-sync/hygiene/check:ci:contracts/build:artifacts/website build and the
# run-gates.ts / scripts/build.ts / website/build.ts entry scripts) always run heavy: their
# combined working set (~4G) thrashes the light (2G) and medium (3.5G) memory.high ceilings.
# An explicit --light/--medium for an aggregate command is promoted to heavy with a notice;
# heavy.lock's single slot serializes aggregates host-wide (no dual-aggregate parallelism).
#
# ci-contracts aggregates additionally default DSH_GATE_CONCURRENCY to 1 (an explicit caller
# value wins): the default 3-worker TS-program fan-out measured ~8.7G, above heavy memory.high.
#
# Teardown: the wrapper traps TERM/INT/HUP/EXIT, interrupts its own wait sleep, and kills
# only its own child process tree (the systemd-run scope payload included), so a killed
# wrapper never leaves an orphan scope holding a flock slot. Other sessions' scopes are
# never touched.
#
# Local policy (CI=true exempts both guards in this wrapper; whole-repo CI lint also requires DSH_ALLOW_TYPE_AWARE_LINT=1):
#   - Lint never runs locally: oxlint, run-oxlint.ts, tsrs-lint, and `pnpm run lint*` are refused.
#     Whole-repo type-aware lint is also disabled in CI by default; daily dev uses IDE diagnostics, tsrs typecheck, focused tests.
#   - Compiler fallback is refused: DSH_TYPESCRIPT_COMPILER=typescript6/typescript7 and
#     typecheck:cross-check need DSH_ALLOW_LOCAL_TS6=1 / DSH_ALLOW_LOCAL_TS7=1 for edge debugging.
#
# Sourcing this file defines its functions without running the gate, so specs can exercise
# classify_command and the guards directly.
set -euo pipefail

DSH_HOME_DIR="${DSH_HOME:-/root/.dsh}"
LOCK_DIR="${DSH_HOME_DIR}/locks"
HEAVY_LOCK="${DSH_HOME_DIR}/heavy.lock"
COMPILE_CACHE_DIR="${DSH_NODE_COMPILE_CACHE:-/root/.cache/dsh-node-compile}"
NODE_BIN_V24="/usr/local/lib/nodejs/node-v24.22.3-linux-x64/bin"

LIGHT_SLOTS="${DSH_LIGHT_SLOTS:-3}"
MEDIUM_SLOTS="${DSH_MEDIUM_SLOTS:-2}"
LIGHT_MIN_AVAIL_KB="${DSH_LIGHT_MIN_AVAIL_KB:-2621440}"    # 2.5 GiB
MEDIUM_MIN_AVAIL_KB="${DSH_MEDIUM_MIN_AVAIL_KB:-4194304}"  # 4.0 GiB
HEAVY_MIN_AVAIL_KB="${DSH_HEAVY_MIN_AVAIL_KB:-4194304}"    # 4.0 GiB
# Swap rescue: at or above the guardian's SwapFree floor, combined avail+swap headroom
# at the rescue total also admits heavy; below the floor only the MemAvailable clause
# counts, because a nearly exhausted swap is not reclaimable headroom.
HEAVY_SWAP_GUARD_MIN_FREE_KB="${DSH_HEAVY_SWAP_GUARD_MIN_FREE_KB:-524288}"   # 512 MiB
HEAVY_SWAP_RESCUE_TOTAL_KB="${DSH_HEAVY_SWAP_RESCUE_TOTAL_KB:-6291456}"      # 6.0 GiB

LOCK_FILE_HELD=""
CHILD_PID=""
WAIT_PID=""

mem_available_kb() {
  awk '/MemAvailable/{print $2; exit}' /proc/meminfo
}

mem_swap_free_kb() {
  awk '/SwapFree/{print $2; exit}' /proc/meminfo
}

# Heavy admission: MemAvailable at the tier threshold, or — only while the swap guardian
# holds — combined avail+SwapFree headroom at the rescue total. The production steady state
# (web, IDE/language servers, services, WSL2 kernel overhead) keeps MemAvailable near 5G on
# this host, so the floor sits below that steady state and the rescue counts reclaimable
# swap headroom for transient dips; a floor above the steady state deadlocks the queue.
heavy_mem_ok() {
  local avail_kb swap_free_kb
  avail_kb=$(mem_available_kb)
  [ "$avail_kb" -ge "$HEAVY_MIN_AVAIL_KB" ] && return 0
  swap_free_kb=$(mem_swap_free_kb)
  [ "$swap_free_kb" -ge "$HEAVY_SWAP_GUARD_MIN_FREE_KB" ] || return 1
  [ $(( avail_kb + swap_free_kb )) -ge "$HEAVY_SWAP_RESCUE_TOTAL_KB" ]
}

show_status() {
  local avail_kb swap_used_kb swap_tot_kb
  avail_kb=$(mem_available_kb)
  swap_tot_kb=$(awk '/SwapTotal/{print $2; exit}' /proc/meminfo)
  swap_used_kb=$(( swap_tot_kb - $(awk '/SwapFree/{print $2; exit}' /proc/meminfo) ))
  printf 'MemAvailable: %.2f GiB | SwapUsed: %.2f / %.2f GiB\n' \
    "$(awk -v k="$avail_kb" 'BEGIN{printf k/1048576}')" \
    "$(awk -v k="$swap_used_kb" 'BEGIN{printf k/1048576}')" \
    "$(awk -v k="$swap_tot_kb" 'BEGIN{printf k/1048576}')"
  echo "Locks:"
  for f in "$HEAVY_LOCK" "$LOCK_DIR"/medium-*.lock "$LOCK_DIR"/light-*.lock; do
    [ -e "$f" ] || continue
    local holders
    holders=$(fuser "$f" 2>/dev/null | xargs || true)
    printf '  %-42s holders=[%s]\n' "$f" "$holders"
  done
  if command -v systemctl >/dev/null 2>&1; then
    echo "Active cgroup scopes:"
    systemctl list-units 'run-*.scope' --no-legend --no-pager 2>/dev/null | grep -E 'dsh-|run-' | head -n 10 || true
  fi
}

classify_command() {
  local cmd="$*"
  if printf '%s' "$cmd" | grep -Eiq '(^|[^[:alnum:]_-])(typecheck|pnpm[[:space:]]+run[[:space:]]+build([[:space:]]|$|[;&|])|build:official|build:lib|build-workspace|build-personal|scripts/build\.ts|scripts/run-gates\.ts|docker([[:space:]]|$)|--coverage|browser-bound|liveshare|build131|pnpm[[:space:]]+run[[:space:]]+lint([:=[:space:]]|$|[;&|])|npm[[:space:]]+run[[:space:]]+lint([:=[:space:]]|$|[;&|]))'; then
    printf 'heavy'
    return
  fi
  # Aggregate programs (root tsconfig.host/client/solution) and the type-aware lint backend are heavy.
  if printf '%s' "$cmd" | grep -Eiq '(^|[^[:alnum:]_-])tsrs-lint' \
    || printf '%s' "$cmd" | grep -Eiq 'tsc-compat[[:space:]]+(-b|-p|--build|--project)[[:space:]]+(--noCheck[[:space:]]+)?tsconfig\.' \
    || printf '%s' "$cmd" | grep -Eiq 'tsc[[:space:]]+(-b|-p|--build|--project)[[:space:]]+tsconfig\.' \
    || printf '%s' "$cmd" | grep -Eiq 'tsrs[[:space:]]+(-b|-p|--build|--project)[[:space:]]+tsconfig\.'; then
    printf 'heavy'
    return
  fi
  if printf '%s' "$cmd" | grep -Eiq '(run-oxlint\.ts|(^|[^[:alnum:]_.-])oxlint)([[:space:]]|$|[;&|])' && ! printf '%s' "$cmd" | grep -Fq '.oxlintrc.staged.json'; then
    printf 'heavy'
    return
  fi
  if printf '%s' "$cmd" | grep -Eiq '(pnpm[[:space:]]+install|npm[[:space:]]+install|rebuild-client|tsdown|publish-plus|npm[[:space:]]+publish|npm[[:space:]]+pack|dsh-plus-build|dsh-plus-mirror|build-personal-release|dsh-wt-setup)'; then
    printf 'medium'
    return
  fi
  # Two or more project paths after -b make a multi-project compile: medium.
  if printf '%s' "$cmd" | grep -Eiq 'tsc-compat[[:space:]]+(-b|--build)[[:space:]]+(--noCheck[[:space:]]+)?[^[:space:]-][^[:space:]]*[[:space:]]+[^[:space:]-]' \
    || printf '%s' "$cmd" | grep -Eiq 'tsc[[:space:]]+(-b|--build)[[:space:]]+(--noCheck[[:space:]]+)?[^[:space:]-][^[:space:]]*[[:space:]]+[^[:space:]-]' \
    || printf '%s' "$cmd" | grep -Eiq 'tsrs[[:space:]]+(-b|--build)[[:space:]]+(--noCheck[[:space:]]+)?[^[:space:]-][^[:space:]]*[[:space:]]+[^[:space:]-]'; then
    printf 'medium'
    return
  fi
  if printf '%s' "$cmd" | grep -Eiq '(vitest|test:stage-package|test:focused|\.oxlintrc\.staged\.json|verify-translation-pairing|verify-md-links|verify-agent-note-|dsh-verify-3091)' \
    || printf '%s' "$cmd" | grep -Eiq 'tsc-compat[[:space:]]+(-b|-p|--build|--project)[[:space:]]+(--noCheck[[:space:]]+)?(packages|apps|native|vendor)/' \
    || printf '%s' "$cmd" | grep -Eiq 'tsc[[:space:]]+(-b|-p|--build|--project)[[:space:]]+(packages|apps|native|vendor)/' \
    || printf '%s' "$cmd" | grep -Eiq 'tsrs[[:space:]]+(-b|-p|--build|--project)[[:space:]]+(packages|apps|native|vendor)/'; then
    printf 'light'
    return
  fi
  printf 'heavy'
}

# Aggregate gate surfaces: multi-gate runners whose combined working set (~4G) exceeds the
# light/medium memory.high ceilings (six thrash incidents on 2026-12-10/11, proposal
# 2026-12-10-patrol-docsync-thrash-retier). Whitelist = named aggregate package scripts plus
# the aggregate entry script paths; pnpm/npm flags before `run` are tolerated.
is_aggregate_command() {
  local cmd="$*"
  if printf '%s' "$cmd" | grep -Eiq '(pnpm|npm)[[:space:]]+([^[:space:]]+[[:space:]]+)*run[[:space:]]+(doc-sync|hygiene|check:ci:contracts|build:artifacts|website:build|docs:build|docs:build:mpa)([[:space:]]|$|[;&|])'; then
    return 0
  fi
  # pnpm allows omitting `run`.
  if printf '%s' "$cmd" | grep -Eiq 'pnpm[[:space:]]+(doc-sync|hygiene|check:ci:contracts|build:artifacts|website:build|docs:build|docs:build:mpa)([[:space:]]|$|[;&|])'; then
    return 0
  fi
  # Root whole-repo build/typecheck aggregates (exact `run` form; --filter single-package
  # builds keep their requested tier).
  if printf '%s' "$cmd" | grep -Eiq '(^|[;&|][[:space:]]*)(pnpm|npm)[[:space:]]+run[[:space:]]+(build|typecheck)([[:space:]]|$|[;&|])'; then
    return 0
  fi
  if printf '%s' "$cmd" | grep -Eiq '(run-gates\.ts|scripts/build\.ts|website/build\.ts)([[:space:]]|$|[;&|])'; then
    return 0
  fi
  if printf '%s' "$cmd" | grep -Eiq 'pnpm[[:space:]]+--filter[[:space:]]+@deepseek-ai/website[[:space:]]+run[[:space:]]+build([[:space:]]|$|[;&|])'; then
    return 0
  fi
  return 1
}

# Effective tier for a requested tier plus command: aggregates promote light/medium to heavy.
resolve_aggregate_tier() {
  local tier="$1"
  shift
  if [ "$tier" != "heavy" ] && is_aggregate_command "$*"; then
    printf 'heavy'
  else
    printf '%s' "$tier"
  fi
}

# The ci-contracts aggregate's TS-program scan gates each build a full program (2-3G); the
# default 3-worker fan-out measured ~8.7G on current master, above heavy memory.high. One
# worker fits the heavy tier.
is_ci_contracts_command() {
  local cmd="$*"
  if printf '%s' "$cmd" | grep -Eiq '(pnpm|npm)[[:space:]]+([^[:space:]]+[[:space:]]+)*run[[:space:]]+check:ci:contracts([[:space:]]|$|[;&|])'; then
    return 0
  fi
  if printf '%s' "$cmd" | grep -Eiq 'pnpm[[:space:]]+check:ci:contracts([[:space:]]|$|[;&|])'; then
    return 0
  fi
  if printf '%s' "$cmd" | grep -Eiq 'run-gates\.ts[[:space:]]+ci-contracts([[:space:]]|$|[;&|])'; then
    return 0
  fi
  return 1
}

# Effective gate concurrency: an explicit DSH_GATE_CONCURRENCY always wins; otherwise
# ci-contracts aggregates default to 1 and other commands leave the run-gates default.
effective_gate_concurrency() {
  if [ -n "${DSH_GATE_CONCURRENCY:-}" ]; then
    printf '%s' "$DSH_GATE_CONCURRENCY"
    return
  fi
  if is_ci_contracts_command "$@"; then
    printf '1'
  fi
}

guard_local_full_lint() {
  [ "${CI:-}" = "true" ] && return 0
  local cmd="$*"
  if printf '%s' "$cmd" | grep -Eiq '(^|[^[:alnum:]_-])tsrs-lint' || printf '%s' "${OXLINT_TSGOLINT_PATH:-}" | grep -Fq 'tsrs-lint'; then
    echo "serial-heavy: tsrs-lint must not run on this host; CI lint uses the pinned oxlint backend. Use tsrs typecheck and focused tests locally." >&2
    return 2
  fi
  if printf '%s' "$cmd" | grep -Eiq '(^|[^[:alnum:]_-])(pnpm[[:space:]]+run[[:space:]]+lint([:=[:space:]]|$|[;&|])|npm[[:space:]]+run[[:space:]]+lint([:=[:space:]]|$|[;&|])|(run-oxlint\.ts|oxlint)([[:space:]]|$|[;&|]))'; then
    cat >&2 <<'EOF'
serial-heavy: lint never runs locally on this host (host freeze/OOM policy).
  Daily dev relies on IDE diagnostics, incremental tsrs typecheck, and focused Vitest;
  whole-repo type-aware lint is also off by default in CI (`DSH_ALLOW_TYPE_AWARE_LINT=1` opt-in). There is no local override.
EOF
    return 2
  fi
}

guard_local_compiler_fallback() {
  [ "${CI:-}" = "true" ] && return 0
  local cmd="$*"
  if [ "${DSH_TYPESCRIPT_COMPILER:-}" = "typescript7" ] && [ "${DSH_ALLOW_LOCAL_TS7:-0}" != "1" ]; then
    echo "serial-heavy: local typescript7 is forbidden by host policy (set DSH_ALLOW_LOCAL_TS7=1 --heavy if debugging)." >&2
    return 2
  fi
  if { [ "${DSH_TYPESCRIPT_COMPILER:-}" = "typescript6" ] || printf '%s' "$cmd" | grep -Eiq '(^|[^[:alnum:]_-])typecheck:cross-check([[:space:]]|$|[;&|])'; } \
    && [ "${DSH_ALLOW_LOCAL_TS6:-0}" != "1" ]; then
    cat >&2 <<'EOF'
serial-heavy: fallback to typescript6 (8 GiB heap) is disabled on this host; use tsrs.
  Override only for intentional edge-parity checks with:
    DSH_ALLOW_LOCAL_TS6=1 serial-heavy.sh --heavy <cmd>
EOF
    return 2
  fi
}

sanitize_node_options() {
  local raw="${1:-}"
  local target_mb="$2"
  local cleaned
  cleaned=$(printf '%s' "$raw" | sed -E 's/--max-old-space-size(=[0-9]+|[[:space:]]+[0-9]+)?//g' | xargs || true)
  if [ -n "$cleaned" ]; then
    printf '%s --max-old-space-size=%s' "$cleaned" "$target_mb"
  else
    printf -- '--max-old-space-size=%s' "$target_mb"
  fi
}

acquire_slot_flock() {
  local prefix="$1"
  local max_slots="$2"
  local min_avail_kb="$3"
  local wait_secs="$4"
  local acquired=0
  local i lock_path avail_kb
  while [ "$acquired" -eq 0 ]; do
    avail_kb=$(mem_available_kb)
    if [ "$avail_kb" -ge "$min_avail_kb" ]; then
      for ((i = 0; i < max_slots; i++)); do
        lock_path="${LOCK_DIR}/${prefix}-${i}.lock"
        exec 9>"$lock_path"
        if flock -n 9; then
          LOCK_FILE_HELD="$lock_path"
          acquired=1
          break
        fi
        exec 9>&-
      done
    fi
    [ "$acquired" -eq 1 ] && break
    sleep "$wait_secs"
  done
}

# Interruptible wait sleep: TERM/INT/HUP traps kill WAIT_PID so teardown never waits out
# the poll interval. Host hotfix of 2026-12-13 (heavy-gate starvation incident).
sleep_interruptible() {
  local sleep_secs="$1"
  sleep "$sleep_secs" &
  WAIT_PID=$!
  wait "$WAIT_PID" 2>/dev/null || true
  WAIT_PID=""
}

# Heavy admission waits for memory BEFORE taking the exclusive lock: a memory-starved
# waiter must never hold heavy.lock against another heavy caller that would fit. The
# admission predicate is swap-aware (heavy_mem_ok); the wait never holds the lock.
acquire_heavy_lock() {
  local avail_kb swap_free_kb
  while :; do
    if heavy_mem_ok; then
      exec 9>"$HEAVY_LOCK"
      if flock -n 9; then
        LOCK_FILE_HELD="$HEAVY_LOCK"
        return 0
      fi
      exec 9>&-
    else
      avail_kb="$(mem_available_kb)"
      swap_free_kb="$(mem_swap_free_kb)"
      echo "[serial-heavy] waiting on memory (avail=${avail_kb}K swapfree=${swap_free_kb}K, need ${HEAVY_MIN_AVAIL_KB}K or swap rescue) before heavy lock" >&2
    fi
    sleep_interruptible "${DSH_WAIT_POLL:-5}"
  done
}

# Kill a process tree this wrapper owns, children first. Only descendants of the given pid
# are touched, so other sessions' scopes and processes are never signalled.
kill_own_tree() {
  local sig="$1" pid="$2" child
  for child in $(pgrep -P "$pid" 2>/dev/null); do
    kill_own_tree "$sig" "$child"
  done
  kill "-$sig" "$pid" 2>/dev/null || true
}

# True when the pid exists and is not a zombie (an exited-but-unreaped child must not spin
# the grace loop). The state field follows the last ')' of /proc/<pid>/stat.
alive_not_zombie() {
  local stat state
  stat=$(cat "/proc/$1/stat" 2>/dev/null) || return 1
  state=${stat##*) }
  [ "${state%% *}" != "Z" ]
}

# Reap our own background child on wrapper teardown so a killed wrapper never leaves an
# orphan systemd-run scope (or direct child) holding a flock slot. Idempotent.
cleanup_own_job() {
  local pid="$CHILD_PID" i
  CHILD_PID=""
  [ -n "$pid" ] || return 0
  alive_not_zombie "$pid" || return 0
  kill_own_tree TERM "$pid"
  for ((i = 0; i < 10; i++)); do
    alive_not_zombie "$pid" || return 0
    sleep 0.5
  done
  kill_own_tree KILL "$pid"
}

# Run one child in the background and wait for it, so TERM/INT/HUP traps interrupt the wait
# and clean up immediately. stdin is preserved via fd 8 (bash would otherwise give an async
# child /dev/null); the exit code propagates unchanged.
run_child_and_wait() {
  exec 8<&0
  "$@" <&8 &
  CHILD_PID=$!
  exec 8<&-
  local rc=0
  wait "$CHILD_PID" || rc=$?
  CHILD_PID=""
  return "$rc"
}

run_in_cgroup_or_direct() {
  local desc="$1"
  local mem_high="$2"
  local mem_max="$3"
  local swap_max="$4"
  local cpu_quota="${5:-400%}"
  shift 5
  if [ "${DSH_DISABLE_CGROUP:-0}" != "1" ] && [ -d /sys/fs/cgroup ] && command -v systemd-run >/dev/null 2>&1; then
    if run_child_and_wait systemd-run --quiet --scope \
      -p "MemoryHigh=${mem_high}" \
      -p "MemoryMax=${mem_max}" \
      -p "MemorySwapMax=${swap_max}" \
      -p "CPUQuota=${cpu_quota}" \
      -p "OOMPolicy=kill" \
      --description="$desc" \
      -- "$@"; then
      return 0
    else
      return $?
    fi
  fi
  run_child_and_wait "$@"
}

main() {
  local TIER="${DSH_GATE_TIER:-auto}"
  while [ $# -gt 0 ]; do
    case "$1" in
      --light|--no-slot)
        TIER="light"; shift ;;
      --medium)
        TIER="medium"; shift ;;
      --heavy)
        TIER="heavy"; shift ;;
      --auto)
        TIER="auto"; shift ;;
      --status)
        show_status; exit 0 ;;
      --)
        shift; break ;;
      -h|--help)
        sed -n '2,45p' "$0"; exit 0 ;;
      *)
        break ;;
    esac
  done

  if [ $# -eq 0 ]; then
    echo "serial-heavy: missing command" >&2
    exit 2
  fi

  guard_local_full_lint "$*"
  guard_local_compiler_fallback "$*"

  WAIT_PID=""
  trap '[ -n "${WAIT_PID:-}" ] && kill "$WAIT_PID" 2>/dev/null || true; cleanup_own_job; exit 143' TERM
  trap '[ -n "${WAIT_PID:-}" ] && kill "$WAIT_PID" 2>/dev/null || true; cleanup_own_job; exit 130' INT
  trap '[ -n "${WAIT_PID:-}" ] && kill "$WAIT_PID" 2>/dev/null || true; cleanup_own_job; exit 129' HUP
  trap 'cleanup_own_job' EXIT

  mkdir -p "$LOCK_DIR" "$COMPILE_CACHE_DIR"

  if [ "$TIER" = "auto" ]; then
    TIER=$(classify_command "$*")
  fi

  local promoted_tier
  promoted_tier=$(resolve_aggregate_tier "$TIER" "$*")
  if [ "$promoted_tier" != "$TIER" ]; then
    echo "[serial-heavy] aggregate gate detected: promoting $TIER -> heavy (aggregate working set ~4G exceeds light/medium memory.high; heavy.lock serializes aggregates). Pass --heavy explicitly to skip this notice." >&2
    TIER="$promoted_tier"
  fi

  local gate_conc
  gate_conc=$(effective_gate_concurrency "$*")
  if [ -n "$gate_conc" ] && [ -z "${DSH_GATE_CONCURRENCY:-}" ]; then
    export DSH_GATE_CONCURRENCY="$gate_conc"
    echo "[serial-heavy] ci-contracts aggregate: auto-setting DSH_GATE_CONCURRENCY=1 (default 3-worker TS-program fan-out measured ~8.7G > heavy memory.high 8G; explicit caller values are respected)." >&2
  fi

  # Guarantee Node v24.22.3 first on PATH even if launched from legacy runtime env
  if [ -d "$NODE_BIN_V24" ]; then
    case ":${PATH}:" in
      *":${NODE_BIN_V24}:"*) ;;
      *) export PATH="${NODE_BIN_V24}:${PATH}" ;;
    esac
  fi

  if [ -z "${NODE_COMPILE_CACHE:-}" ]; then
    export NODE_COMPILE_CACHE="$COMPILE_CACHE_DIR"
  fi

  export RAYON_NUM_THREADS="${RAYON_NUM_THREADS:-4}"
  export TOKIO_WORKER_THREADS="${TOKIO_WORKER_THREADS:-4}"

  if [ "${CI:-}" != "true" ]; then
    if [ "${DSH_ALLOW_LOCAL_TS6:-0}" != "1" ] && [ "${DSH_ALLOW_LOCAL_TS7:-0}" != "1" ]; then
      export DSH_TYPESCRIPT_COMPILER="tsrs"
    elif [ -z "${DSH_TYPESCRIPT_COMPILER:-}" ]; then
      export DSH_TYPESCRIPT_COMPILER="tsrs"
    fi
  fi

  local MIN_AVAIL_KB HEAP_MB MEM_HIGH MEM_MAX SWAP_MAX CPU_QUOTA
  case "$TIER" in
    light)
      MIN_AVAIL_KB="$LIGHT_MIN_AVAIL_KB"
      HEAP_MB="${DSH_LIGHT_HEAP_MB:-1536}"
      MEM_HIGH="${DSH_LIGHT_MEM_HIGH:-2G}"
      MEM_MAX="${DSH_LIGHT_MEM_MAX:-3G}"
      SWAP_MAX="${DSH_LIGHT_SWAP_MAX:-256M}"
      CPU_QUOTA="${DSH_LIGHT_CPU_QUOTA:-200%}"
      ;;
    medium)
      MIN_AVAIL_KB="$MEDIUM_MIN_AVAIL_KB"
      HEAP_MB="${DSH_MEDIUM_HEAP_MB:-3072}"
      MEM_HIGH="${DSH_MEDIUM_MEM_HIGH:-3500M}"
      MEM_MAX="${DSH_MEDIUM_MEM_MAX:-4500M}"
      SWAP_MAX="${DSH_MEDIUM_SWAP_MAX:-512M}"
      CPU_QUOTA="${DSH_MEDIUM_CPU_QUOTA:-300%}"
      ;;
    heavy)
      MIN_AVAIL_KB="$HEAVY_MIN_AVAIL_KB"
      HEAP_MB="${DSH_HEAVY_HEAP_MB:-4096}"
      MEM_HIGH="${DSH_HEAVY_MEM_HIGH:-6G}"
      MEM_MAX="${DSH_HEAVY_MEM_MAX:-8G}"
      SWAP_MAX="${DSH_HEAVY_SWAP_MAX:-1G}"
      CPU_QUOTA="${DSH_HEAVY_CPU_QUOTA:-400%}"
      ;;
    *)
      echo "serial-heavy: invalid tier '$TIER'" >&2
      exit 2
      ;;
  esac

  export NODE_OPTIONS
  NODE_OPTIONS=$(sanitize_node_options "${NODE_OPTIONS:-}" "$HEAP_MB")

  LOCK_FILE_HELD=""
  local INNER_DEPTH=$(( ${DSH_SERIAL_HEAVY_DEPTH:-0} + 1 ))
  local OUTER_TIER="${DSH_SERIAL_HEAVY_ACTIVE_TIER:-}"

  # Avoid self-deadlock on nested calls when an outer tier already holds >= rank lock
  local skip_lock=0
  if [ -n "$OUTER_TIER" ]; then
    if [ "$OUTER_TIER" = "heavy" ]; then
      skip_lock=1
    elif [ "$OUTER_TIER" = "medium" ] && [ "$TIER" != "heavy" ]; then
      skip_lock=1
    elif [ "$OUTER_TIER" = "light" ] && [ "$TIER" = "light" ]; then
      skip_lock=1
    fi
  fi

  if [ "$skip_lock" -eq 0 ]; then
    case "$TIER" in
      light)
        acquire_slot_flock "light" "$LIGHT_SLOTS" "$MIN_AVAIL_KB" 1
        ;;
      medium)
        acquire_slot_flock "medium" "$MEDIUM_SLOTS" "$MIN_AVAIL_KB" 2
        ;;
      heavy)
        acquire_heavy_lock
        ;;
    esac
  fi

  local avail_kb_now
  avail_kb_now=$(mem_available_kb)
  export DSH_SERIAL_HEAVY_DEPTH="$INNER_DEPTH"
  export DSH_SERIAL_HEAVY_ACTIVE_TIER="${OUTER_TIER:-$TIER}"

  echo "[serial-heavy] tier=$TIER slot=${LOCK_FILE_HELD:-nested} available=$(awk -v k="$avail_kb_now" 'BEGIN{printf "%.1fG", k/1048576}') max_old_space=${HEAP_MB}M cgroup=${MEM_HIGH}/${MEM_MAX}/swap=${SWAP_MAX}: $*" >&2

  if [ "$skip_lock" -eq 1 ]; then
    # Already executing inside an active tier cgroup scope; preserve outer fence
    run_child_and_wait "$@"
  else
    local clean_cmd
    clean_cmd=$(printf '%s' "$*" | tr '\n\r' '  ' | cut -c1-120)
    run_in_cgroup_or_direct "dsh-${TIER}: ${clean_cmd}" "$MEM_HIGH" "$MEM_MAX" "$SWAP_MAX" "$CPU_QUOTA" "$@"
  fi
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
