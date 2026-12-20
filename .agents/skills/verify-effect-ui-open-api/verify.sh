#!/usr/bin/env bash
set -euo pipefail

# Bash 3.2-safe Verification Harness for effect-ui-open-api.
# Orchestrates Stage A (vite dev + @effect/ui-devtools MCP) and Stage B
# (uninstrumented production server dist/server/index.js).

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
VERIFY_ROOT="${VERIFY_ROOT:-$(cd "${SCRIPT_DIR}/../../.." && pwd)}"

WEB_HOST="${WEB_HOST:-127.0.0.1}"
WEB_PORT="${WEB_PORT:-3000}"
DEVTOOLS_HOST="${DEVTOOLS_HOST:-127.0.0.1}"
DEVTOOLS_PORT="${DEVTOOLS_PORT:-4774}"
API_URL="${API_URL:-${API_INTERNAL_URL:-http://127.0.0.1:9999}}"
VERIFY_REQUIRE_API="${VERIFY_REQUIRE_API:-0}"
VERIFY_EVIDENCE_DIR="${VERIFY_EVIDENCE_DIR:-${VERIFY_ROOT}/.verification}"
VERIFY_STATE_DIR="${VERIFY_STATE_DIR:-${VERIFY_EVIDENCE_DIR}/.state}"
VERIFY_TIMEOUT_SECONDS="${VERIFY_TIMEOUT_SECONDS:-30}"

usage() {
  cat <<'EOF'
Usage: verify.sh <command> [args]

Commands:
  launch [stage-a|stage-b]      Start Stage A (vite dev + DevTools MCP) or Stage B (dist/server/index.js)
                                in a detached process group. Refuses busy ports.
  doctor [stage-a|stage-b|auto] Read-only PID, HTTP, API, and DevTools MCP health probes.
  drive <feature>               Run verification probes and write timestamped evidence bundles.
                                Features: stage-a, stage-b, showcase-and-theming, auth-and-rbac,
                                live-tasks, files-upload-and-download, observability-and-headers, all
  cleanup                       Stop recorded process groups and remove private state while
                                preserving timestamped evidence bundles.

Environment variables:
  WEB_HOST                Default: 127.0.0.1
  WEB_PORT                Default: 3000
  DEVTOOLS_HOST           Default: 127.0.0.1
  DEVTOOLS_PORT           Default: 4774
  API_URL                 Default: http://127.0.0.1:9999
  VERIFY_REQUIRE_API      Set to 1 to fail fast when API_URL/health is offline (Default: 0)
  VERIFY_EVIDENCE_DIR     Default: <repo>/.verification
  VERIFY_STATE_DIR        Default: <VERIFY_EVIDENCE_DIR>/.state
  VERIFY_TIMEOUT_SECONDS  Default: 30
EOF
}

is_port_listening() {
  local host="$1"
  local port="$2"
  node -e '
const net = require("node:net");
const socket = net.createConnection({ host: process.argv[1], port: Number(process.argv[2]) });
const timer = setTimeout(() => { socket.destroy(); process.exit(1); }, 500);
socket.once("connect", () => { clearTimeout(timer); socket.destroy(); process.exit(0); });
socket.once("error", () => { clearTimeout(timer); process.exit(1); });
' "$host" "$port" 2>/dev/null
}

ensure_private_state_dir() {
  local old_umask
  old_umask="$(umask)"
  umask 077
  mkdir -p "$VERIFY_STATE_DIR"
  chmod 700 "$VERIFY_STATE_DIR"
  if [ ! -f "${VERIFY_STATE_DIR}/cookies.txt" ]; then
    : > "${VERIFY_STATE_DIR}/cookies.txt"
  fi
  chmod 600 "${VERIFY_STATE_DIR}/cookies.txt"
  umask "$old_umask"
}

spawn_detached() {
  local log_file="$1"
  local pid_file="$2"
  local pgid_file="$3"
  shift 3

  if command -v python3 >/dev/null 2>&1; then
    (
      exec python3 -c 'import os, sys
try:
    os.setsid()
except PermissionError:
    pass
os.execvp(sys.argv[1], sys.argv[1:])' "$@"
    ) >"$log_file" 2>&1 </dev/null &
  elif command -v perl >/dev/null 2>&1; then
    (
      exec perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die $!' "$@"
    ) >"$log_file" 2>&1 </dev/null &
  elif command -v setsid >/dev/null 2>&1; then
    (
      exec setsid "$@"
    ) >"$log_file" 2>&1 </dev/null &
  else
    echo "Error: Neither python3, perl, nor setsid is available to start a detached process group." >&2
    return 1
  fi

  local child_pid="$!"
  printf '%s\n' "$child_pid" > "$pid_file"
  printf '%s\n' "$child_pid" > "$pgid_file"
}

mcp_initialize_session() {
  local mcp_url="$1"
  curl -sS --max-time 3 -D - -o /dev/null \
    -H 'Content-Type: application/json' \
    -H 'Accept: application/json, text/event-stream' \
    -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"verify-harness","version":"1.0.0"}}}' \
    "$mcp_url" 2>/dev/null \
    | awk 'tolower($1)=="mcp-session-id:" && !found {gsub("\r",""); print $2; found=1}'
}

print_log_tail() {
  local log_file="$1"
  if [ -f "$log_file" ]; then
    echo "--- Last 40 lines of ${log_file} ---" >&2
    tail -n 40 "$log_file" >&2 || true
    echo "--- End of log tail ---" >&2
  fi
}

cmd_launch() {
  local stage="${1:-stage-a}"
  local web_url="http://${WEB_HOST}:${WEB_PORT}"
  local mcp_url="http://${DEVTOOLS_HOST}:${DEVTOOLS_PORT}/mcp"
  local log_file
  local pid_file
  local pgid_file
  local existing_pid
  local elapsed
  local child_pid
  local child_pgid
  local web_ready
  local mcp_ready
  local mcp_session

  case "$stage" in
    stage-a|stage-b)
      ;;
    *)
      echo "Error: Unknown stage '${stage}'. Expected 'stage-a' or 'stage-b'." >&2
      return 2
      ;;
  esac

  if [ "$VERIFY_REQUIRE_API" = "1" ]; then
    if ! curl -fsS --max-time 3 "${API_URL}/health" >/dev/null 2>&1; then
      echo "BLOCKED: hono-open-api is offline at ${API_URL}/health." >&2
      echo "Start hono-open-api (e.g. 'pnpm dev' or 'docker compose up') on port 9999 and retry." >&2
      return 1
    fi
  fi

  if [ -f "${VERIFY_STATE_DIR}/server.pid" ]; then
    existing_pid="$(tr -d '[:space:]' < "${VERIFY_STATE_DIR}/server.pid" 2>/dev/null || true)"
    if is_positive_int "$existing_pid" && kill -0 "$existing_pid" 2>/dev/null; then
      echo "Error: Verification server PID ${existing_pid} is already running (refusing to double-drive). Run 'verify.sh cleanup' first." >&2
      return 1
    fi
  fi

  if is_port_listening "$WEB_HOST" "$WEB_PORT"; then
    echo "Error: Port ${WEB_HOST}:${WEB_PORT} is already in use; refusing to double-drive or terminate an existing process." >&2
    return 1
  fi

  if [ "$stage" = "stage-a" ] && is_port_listening "$DEVTOOLS_HOST" "$DEVTOOLS_PORT"; then
    echo "Error: DevTools MCP port ${DEVTOOLS_HOST}:${DEVTOOLS_PORT} is already in use; refusing to double-drive or terminate an existing process." >&2
    return 1
  fi

  if [ "$stage" = "stage-b" ]; then
    if [ ! -f "${VERIFY_ROOT}/dist/server/index.js" ] || [ ! -f "${VERIFY_ROOT}/dist/client/index.html" ]; then
      echo "Error: Production build artifacts are missing under ${VERIFY_ROOT}/dist/. Run 'pnpm build' before 'verify.sh launch stage-b'." >&2
      return 1
    fi
  fi

  ensure_private_state_dir
  log_file="${VERIFY_STATE_DIR}/${stage}.log"
  pid_file="${VERIFY_STATE_DIR}/server.pid"
  pgid_file="${VERIFY_STATE_DIR}/server.pgid"

  cat > "${VERIFY_STATE_DIR}/stage.env" <<EOF
VERIFY_ACTIVE_STAGE=${stage}
WEB_HOST=${WEB_HOST}
WEB_PORT=${WEB_PORT}
DEVTOOLS_HOST=${DEVTOOLS_HOST}
DEVTOOLS_PORT=${DEVTOOLS_PORT}
API_URL=${API_URL}
EOF
  chmod 600 "${VERIFY_STATE_DIR}/stage.env"

  if [ "$stage" = "stage-a" ]; then
    (
      cd "$VERIFY_ROOT"
      DEVTOOLS_LOG_URL="ws://${DEVTOOLS_HOST}:${DEVTOOLS_PORT}" \
      DEVTOOLS_PORT="${DEVTOOLS_PORT}" \
      API_INTERNAL_URL="${API_URL}" \
      spawn_detached "$log_file" "$pid_file" "$pgid_file" \
        pnpm exec vite dev --host "$WEB_HOST" --port "$WEB_PORT" --strictPort
    )
  else
    (
      cd "$VERIFY_ROOT"
      NODE_ENV=production \
      HOST="${WEB_HOST}" \
      PORT="${WEB_PORT}" \
      API_INTERNAL_URL="${API_URL}" \
      spawn_detached "$log_file" "$pid_file" "$pgid_file" \
        node "${VERIFY_ROOT}/dist/server/index.js"
    )
  fi

  child_pid="$(tr -d '[:space:]' < "$pid_file" 2>/dev/null || true)"
  child_pgid="$(tr -d '[:space:]' < "$pgid_file" 2>/dev/null || true)"

  elapsed=0
  web_ready=0
  mcp_ready=0
  if [ "$stage" = "stage-b" ]; then
    mcp_ready=1
  fi

  while [ "$elapsed" -lt "$VERIFY_TIMEOUT_SECONDS" ]; do
    if ! kill -0 "$child_pid" 2>/dev/null; then
      echo "Error: ${stage} server (PID ${child_pid}) exited prematurely before becoming ready." >&2
      print_log_tail "$log_file"
      terminate_pgid "$child_pgid" "$child_pid"
      rm -f "$pid_file" "$pgid_file"
      return 1
    fi

    if [ "$web_ready" -eq 0 ] && curl -fsS --max-time 2 "${web_url}/health" >/dev/null 2>&1; then
      web_ready=1
    fi

    if [ "$mcp_ready" -eq 0 ]; then
      mcp_session="$(mcp_initialize_session "$mcp_url" || true)"
      if [ -n "$mcp_session" ]; then
        mcp_ready=1
      fi
    fi

    if [ "$web_ready" -eq 1 ] && [ "$mcp_ready" -eq 1 ]; then
      echo "Launched ${stage} (PID=${child_pid}, PGID=${child_pgid}) at ${web_url}."
      if [ "$stage" = "stage-a" ]; then
        echo "DevTools MCP ready at ${mcp_url}."
      fi
      return 0
    fi

    sleep 1
    elapsed=$((elapsed + 1))
  done

  echo "Error: Timed out after ${VERIFY_TIMEOUT_SECONDS}s waiting for ${stage} readiness at ${web_url}." >&2
  print_log_tail "$log_file"
  terminate_pgid "$child_pgid" "$child_pid"
  rm -f "$pid_file" "$pgid_file"
  return 1
}

read_recorded_stage() {
  if [ -f "${VERIFY_STATE_DIR}/stage.env" ]; then
    awk -F= '$1=="VERIFY_ACTIVE_STAGE" {print $2; exit}' "${VERIFY_STATE_DIR}/stage.env" 2>/dev/null || true
  fi
}

mcp_call_tool() {
  local mcp_url="$1"
  local session_id="$2"
  local tool_name="$3"
  local args_json="{}"
  local req_id="${5:-2}"
  if [ "$#" -ge 4 ] && [ -n "$4" ]; then
    args_json="$4"
  fi
  curl -fsS --max-time 5 \
    -H 'Content-Type: application/json' \
    -H 'Accept: application/json, text/event-stream' \
    -H "Mcp-Session-Id: ${session_id}" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":${req_id},\"method\":\"tools/call\",\"params\":{\"name\":\"${tool_name}\",\"arguments\":${args_json}}}" \
    "$mcp_url" 2>/dev/null
}

cmd_doctor() {
  local requested_stage="${1:-auto}"
  local stage="$requested_stage"
  local web_url="http://${WEB_HOST}:${WEB_PORT}"
  local mcp_url="http://${DEVTOOLS_HOST}:${DEVTOOLS_PORT}/mcp"
  local failures=0
  local recorded_pid=""
  local recorded_pgid=""
  local health_raw
  local health_code
  local showcase_raw
  local showcase_code
  local api_code
  local mcp_session
  local mcp_sessions_out

  if [ "$stage" = "auto" ]; then
    stage="$(read_recorded_stage)"
    if [ -z "$stage" ]; then
      stage="stage-a"
    fi
  fi

  case "$stage" in
    stage-a|stage-b)
      ;;
    *)
      echo "Error: Unknown doctor stage '${stage}'. Expected 'stage-a', 'stage-b', or 'auto'." >&2
      return 2
      ;;
  esac

  echo "Doctor (read-only) — stage=${stage} web=${web_url} api=${API_URL}"

  # 1. Recorded PID / PGID liveness check (strictly read-only)
  if [ -f "${VERIFY_STATE_DIR}/server.pid" ]; then
    recorded_pid="$(tr -d '[:space:]' < "${VERIFY_STATE_DIR}/server.pid" 2>/dev/null || true)"
    if [ -f "${VERIFY_STATE_DIR}/server.pgid" ]; then
      recorded_pgid="$(tr -d '[:space:]' < "${VERIFY_STATE_DIR}/server.pgid" 2>/dev/null || true)"
    fi
    if is_positive_int "$recorded_pid" && kill -0 "$recorded_pid" 2>/dev/null; then
      echo "[PASS] PID check: server PID=${recorded_pid} PGID=${recorded_pgid:-unknown} is alive"
    else
      echo "[FAIL] PID check: recorded PID=${recorded_pid:-empty} is not running" >&2
      failures=$((failures + 1))
    fi
  else
    echo "[INFO] PID check: no recorded server.pid in ${VERIFY_STATE_DIR}"
  fi

  # 2. Web /health probe (strictly read-only, in-memory)
  health_raw="$(curl -sS --max-time 3 -i "${web_url}/health" 2>/dev/null || true)"
  health_code="$(awk 'NR==1 {print $2}' <<< "$health_raw" | tr -d '\r')"
  if [ "$health_code" = "200" ] \
    && grep -q '"status":"ok"' <<< "$health_raw" \
    && grep -qi 'cache-control:.*no-store' <<< "$health_raw"; then
    echo "[PASS] HTTP GET /health: 200 ok (cache-control no-store)"
  else
    echo "[FAIL] HTTP GET /health: status=${health_code:-unreachable}" >&2
    failures=$((failures + 1))
  fi

  # 3. Web /showcase SSR HTML probe
  showcase_raw="$(curl -sS --max-time 5 -w '\n%{http_code}' "${web_url}/showcase" 2>/dev/null || true)"
  showcase_code="$(tail -n 1 <<< "$showcase_raw" | tr -d '\r')"
  if [ "$showcase_code" = "200" ] && grep -qi '<!doctype html>' <<< "$showcase_raw"; then
    echo "[PASS] HTTP GET /showcase: 200 SSR HTML"
  else
    echo "[FAIL] HTTP GET /showcase: status=${showcase_code:-unreachable}" >&2
    failures=$((failures + 1))
  fi

  # 4. Backend API /health probe
  api_code="$(curl -sS --max-time 3 -o /dev/null -w '%{http_code}' "${API_URL}/health" 2>/dev/null || true)"
  if [ "$api_code" = "200" ]; then
    echo "[PASS] API GET ${API_URL}/health: 200 ok"
  elif [ "$VERIFY_REQUIRE_API" = "1" ]; then
    echo "[FAIL] API GET ${API_URL}/health: status=${api_code:-offline} (VERIFY_REQUIRE_API=1)" >&2
    failures=$((failures + 1))
  else
    echo "[WARN] API GET ${API_URL}/health: offline (status=${api_code:-unreachable}); continuing because VERIFY_REQUIRE_API=0"
  fi

  # 5. Stage A DevTools MCP probe (no Origin header)
  if [ "$stage" = "stage-a" ]; then
    mcp_session="$(mcp_initialize_session "$mcp_url" || true)"
    if [ -n "$mcp_session" ]; then
      mcp_sessions_out="$(mcp_call_tool "$mcp_url" "$mcp_session" "list_sessions" "{}" 2 || true)"
      if [ -n "$mcp_sessions_out" ]; then
        echo "[PASS] DevTools MCP ${mcp_url}: initialize + list_sessions ok"
      else
        echo "[FAIL] DevTools MCP ${mcp_url}: list_sessions call failed" >&2
        failures=$((failures + 1))
      fi
    else
      echo "[FAIL] DevTools MCP ${mcp_url}: initialize failed or missing Mcp-Session-Id" >&2
      failures=$((failures + 1))
    fi
  fi

  if [ "$failures" -gt 0 ]; then
    echo "Doctor failed with ${failures} failing check(s)." >&2
    return 1
  fi

  echo "Doctor passed all required checks."
  return 0
}

redact_headers() {
  awk '
    BEGIN { IGNORECASE = 0 }
    {
      key = tolower($1)
      if (key == "set-cookie:" || key == "cookie:" || key == "authorization:") {
        print $1 " [REDACTED]"
      } else {
        print $0
      }
    }
  '
}

create_evidence_bundle() {
  local feature="$1"
  local ts
  local bundle_dir

  mkdir -p "$VERIFY_EVIDENCE_DIR"
  ts="$(date -u +%Y%m%dT%H%M%SZ)"
  bundle_dir="${VERIFY_EVIDENCE_DIR}/${ts}-${feature}"
  if [ -d "$bundle_dir" ]; then
    sleep 1
    ts="$(date -u +%Y%m%dT%H%M%SZ)"
    bundle_dir="${VERIFY_EVIDENCE_DIR}/${ts}-${feature}"
  fi
  mkdir -p "$bundle_dir"

  printf 'timestamp\tstage\tfeature\tcheck\tstatus\tdetail\tartifact\n' > "${bundle_dir}/summary.tsv"
  cat > "${bundle_dir}/summary.md" <<EOF
# Verification Evidence: ${feature} (${ts})

| Timestamp | Stage | Feature | Check | Status | Detail | Artifact |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
EOF
  printf '%s' "$bundle_dir"
}

record_summary() {
  local bundle_dir="$1"
  local stage="$2"
  local feature="$3"
  local check_name="$4"
  local status="$5"
  local detail="$6"
  local artifact="${7:--}"
  local now
  local safe_detail

  now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  safe_detail="$(printf '%s' "$detail" | tr '\t\r\n|' '    ')"
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$now" "$stage" "$feature" "$check_name" "$status" "$safe_detail" "$artifact" \
    >> "${bundle_dir}/summary.tsv"
  printf '| %s | %s | %s | `%s` | **%s** | %s | `%s` |\n' \
    "$now" "$stage" "$feature" "$check_name" "$status" "$safe_detail" "$artifact" \
    >> "${bundle_dir}/summary.md"

  if [ "$status" = "FAIL" ]; then
    echo "[FAIL] (${stage}/${feature}) ${check_name}: ${safe_detail}" >&2
  else
    echo "[${status}] (${stage}/${feature}) ${check_name}: ${safe_detail}"
  fi
}

check_zero_devtools_bytes() {
  local bundle_dir="$1"
  local stage="$2"
  local feature="$3"
  local out_file="${bundle_dir}/devtools-zero-bytes.txt"
  local client_dir="${VERIFY_ROOT}/dist/client"
  local server_dir="${VERIFY_ROOT}/dist/server"
  local grep_status=0

  if [ ! -d "$client_dir" ] || [ ! -d "$server_dir" ]; then
    printf 'MISSING: dist/client or dist/server not found under %s\n' "$VERIFY_ROOT" > "$out_file"
    record_summary "$bundle_dir" "$stage" "$feature" "devtools-zero-bytes" "FAIL" \
      "Missing dist/client or dist/server under ${VERIFY_ROOT}" "devtools-zero-bytes.txt"
    return 1
  fi

  if grep -rnE '@effect/ui-devtools|DevToolsVite|DevToolsServer|/__workbench/' "$client_dir" "$server_dir" > "$out_file" 2>&1; then
    grep_status=0
  else
    grep_status=$?
  fi

  if [ "$grep_status" -eq 1 ]; then
    printf 'OK: 0 bytes matching @effect/ui-devtools|DevToolsVite|DevToolsServer|/__workbench/ in dist/client and dist/server\n' > "$out_file"
    record_summary "$bundle_dir" "$stage" "$feature" "devtools-zero-bytes" "PASS" \
      "0 bytes of @effect/ui-devtools or /__workbench/ in dist/client and dist/server" "devtools-zero-bytes.txt"
    return 0
  fi

  record_summary "$bundle_dir" "$stage" "$feature" "devtools-zero-bytes" "FAIL" \
    "Found forbidden @effect/ui-devtools or /__workbench/ bytes in dist/" "devtools-zero-bytes.txt"
  return 1
}

probe_http_health() {
  local bundle_dir="$1"
  local stage="$2"
  local feature="$3"
  local web_url="$4"
  local raw_hdr="${VERIFY_STATE_DIR}/tmp-health.headers"
  local body_file="${bundle_dir}/health.json"
  local hdr_file="${bundle_dir}/health.headers"
  local code

  code="$(curl -sS --max-time 5 -D "$raw_hdr" -o "$body_file" -w '%{http_code}' "${web_url}/health" 2>/dev/null || echo "000")"
  redact_headers < "$raw_hdr" > "$hdr_file" 2>/dev/null || true
  rm -f "$raw_hdr"

  if [ "$code" = "200" ] \
    && grep -q '"status":"ok"' "$body_file" 2>/dev/null \
    && grep -qi 'cache-control:.*no-store' "$hdr_file" 2>/dev/null; then
    record_summary "$bundle_dir" "$stage" "$feature" "health" "PASS" \
      "HTTP 200 ok with cache-control no-store" "health.json"
    return 0
  fi

  record_summary "$bundle_dir" "$stage" "$feature" "health" "FAIL" \
    "Unexpected /health response (status=${code})" "health.json"
  return 1
}

probe_showcase_ssr() {
  local bundle_dir="$1"
  local stage="$2"
  local feature="$3"
  local web_url="$4"
  local req_id="req_verify_showcase_37"
  local raw_hdr="${VERIFY_STATE_DIR}/tmp-showcase.headers"
  local body_file="${bundle_dir}/showcase.html"
  local hdr_file="${bundle_dir}/showcase.headers"
  local code

  code="$(curl -sS --max-time 10 -H "X-Request-Id: ${req_id}" -D "$raw_hdr" -o "$body_file" -w '%{http_code}' "${web_url}/showcase" 2>/dev/null || echo "000")"
  redact_headers < "$raw_hdr" > "$hdr_file" 2>/dev/null || true
  rm -f "$raw_hdr"

  if [ "$code" = "200" ] \
    && grep -qi '<!doctype html>' "$body_file" 2>/dev/null \
    && grep -qi "x-request-id:.*${req_id}" "$hdr_file" 2>/dev/null \
    && ! grep -q 'session\.token' "$body_file" 2>/dev/null; then
    if [ "$stage" = "stage-b" ] && ! grep -qi 'cache-control:.*private.*no-store' "$hdr_file" 2>/dev/null; then
      record_summary "$bundle_dir" "$stage" "$feature" "showcase-ssr" "FAIL" \
        "Stage B /showcase missing cache-control: private, no-store" "showcase.headers"
      return 1
    fi
    record_summary "$bundle_dir" "$stage" "$feature" "showcase-ssr" "PASS" \
      "HTTP 200 SSR HTML with echoed X-Request-Id and zero session.token leak" "showcase.headers"
    return 0
  fi

  record_summary "$bundle_dir" "$stage" "$feature" "showcase-ssr" "FAIL" \
    "Unexpected /showcase response (status=${code})" "showcase.headers"
  return 1
}

probe_workbench() {
  local bundle_dir="$1"
  local stage="$2"
  local feature="$3"
  local web_url="$4"
  local body_file="${bundle_dir}/workbench.html"
  local code

  code="$(curl -sS -L --max-time 5 -o "$body_file" -w '%{http_code}' "${web_url}/__workbench/" 2>/dev/null || echo "000")"
  if [ "$stage" = "stage-a" ]; then
    if [ "$code" = "200" ] && grep -qi '<!doctype html>' "$body_file" 2>/dev/null; then
      record_summary "$bundle_dir" "$stage" "$feature" "workbench" "PASS" \
        "Stage A /__workbench/ served HTTP 200 HTML" "workbench.html"
      return 0
    fi
    record_summary "$bundle_dir" "$stage" "$feature" "workbench" "FAIL" \
      "Stage A /__workbench/ expected HTTP 200, got ${code}" "workbench.html"
    return 1
  else
    if [ "$code" = "404" ] && ! grep -q '/@effect-ui/workbench' "$body_file" 2>/dev/null; then
      record_summary "$bundle_dir" "$stage" "$feature" "workbench-disabled-prod" "PASS" \
        "Stage B /__workbench/ returned HTTP 404 (disabled in prod)" "workbench.html"
      return 0
    fi
    record_summary "$bundle_dir" "$stage" "$feature" "workbench-disabled-prod" "FAIL" \
      "Stage B /__workbench/ expected HTTP 404, got ${code}" "workbench.html"
    return 1
  fi
}

probe_otlp_unconfigured() {
  local bundle_dir="$1"
  local stage="$2"
  local feature="$3"
  local web_url="$4"
  local code

  code="$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' \
    -X POST -H 'content-type: application/json' -d '{}' \
    "${web_url}/otlp/v1/traces" 2>/dev/null || echo "000")"
  if [ "$code" = "404" ]; then
    record_summary "$bundle_dir" "$stage" "$feature" "otlp-unconfigured-404" "PASS" \
      "POST /otlp/v1/traces returned HTTP 404 when OTLP endpoint unset" "-"
    return 0
  fi
  record_summary "$bundle_dir" "$stage" "$feature" "otlp-unconfigured-404" "FAIL" \
    "POST /otlp/v1/traces expected HTTP 404, got ${code}" "-"
  return 1
}

probe_protected_route_with_cookie_jar() {
  local bundle_dir="$1"
  local stage="$2"
  local feature="$3"
  local web_url="$4"
  local route_path="${5:-/tasks}"
  local cookie_jar="${VERIFY_STATE_DIR}/cookies.txt"
  local raw_hdr="${VERIFY_STATE_DIR}/tmp-protected.headers"
  local safe_name
  local hdr_file
  local code

  safe_name="$(printf '%s' "$route_path" | sed 's#^/##; s#[^A-Za-z0-9_-]#-#g')"
  hdr_file="${bundle_dir}/protected-${safe_name}.headers"

  code="$(curl -sS --max-time 5 \
    -b "$cookie_jar" -c "$cookie_jar" \
    -D "$raw_hdr" -o /dev/null -w '%{http_code}' \
    "${web_url}${route_path}" 2>/dev/null || echo "000")"
  chmod 600 "$cookie_jar" 2>/dev/null || true
  redact_headers < "$raw_hdr" > "$hdr_file" 2>/dev/null || true
  rm -f "$raw_hdr"

  if [ "$code" = "302" ] && grep -qi 'location:.*\/login' "$hdr_file" 2>/dev/null; then
    record_summary "$bundle_dir" "$stage" "$feature" "protected-${safe_name}" "PASS" \
      "HTTP 302 redirect to /login with private cookie jar isolated in state dir" "protected-${safe_name}.headers"
    return 0
  fi

  if [ "$code" = "503" ] && [ "$VERIFY_REQUIRE_API" != "1" ]; then
    record_summary "$bundle_dir" "$stage" "$feature" "protected-${safe_name}" "PASS" \
      "HTTP 503 fail-closed because upstream API is offline (VERIFY_REQUIRE_API=0)" "protected-${safe_name}.headers"
    return 0
  fi

  record_summary "$bundle_dir" "$stage" "$feature" "protected-${safe_name}" "FAIL" \
    "GET ${route_path} unexpected status=${code}" "protected-${safe_name}.headers"
  return 1
}

probe_api_proxy() {
  local bundle_dir="$1"
  local stage="$2"
  local feature="$3"
  local web_url="$4"
  local body_file="${bundle_dir}/api-health.json"
  local code

  code="$(curl -sS --max-time 5 -o "$body_file" -w '%{http_code}' "${web_url}/api/health" 2>/dev/null || echo "000")"
  if [ "$code" = "200" ]; then
    record_summary "$bundle_dir" "$stage" "$feature" "api-proxy-health" "PASS" \
      "GET /api/health proxied HTTP 200 to live hono-open-api" "api-health.json"
    return 0
  fi

  if [ "$code" = "502" ] && [ "$VERIFY_REQUIRE_API" != "1" ] && grep -q '"code":"BAD_GATEWAY"' "$body_file" 2>/dev/null; then
    record_summary "$bundle_dir" "$stage" "$feature" "api-proxy-health" "PASS" \
      "GET /api/health returned HTTP 502 BAD_GATEWAY JSON while API offline (VERIFY_REQUIRE_API=0)" "api-health.json"
    return 0
  fi

  record_summary "$bundle_dir" "$stage" "$feature" "api-proxy-health" "FAIL" \
    "GET /api/health unexpected status=${code}" "api-health.json"
  return 1
}

probe_stage_a_mcp() {
  local bundle_dir="$1"
  local stage="$2"
  local feature="$3"
  local mcp_url="http://${DEVTOOLS_HOST}:${DEVTOOLS_PORT}/mcp"
  local sessions_file="${bundle_dir}/mcp-sessions.txt"
  local counts_file="${bundle_dir}/mcp-counts.txt"
  local mcp_session
  local sessions_raw
  local session_ids
  local sid
  local count_raw
  local check_ok=0

  mcp_session="$(mcp_initialize_session "$mcp_url" || true)"
  if [ -z "$mcp_session" ]; then
    record_summary "$bundle_dir" "$stage" "$feature" "devtools-mcp" "FAIL" \
      "Failed to initialize DevTools MCP session at ${mcp_url}" "-"
    return 1
  fi

  sessions_raw="$(mcp_call_tool "$mcp_url" "$mcp_session" "list_sessions" "{}" 2 || true)"
  printf '%s\n' "$sessions_raw" > "$sessions_file"
  if [ -z "$sessions_raw" ]; then
    record_summary "$bundle_dir" "$stage" "$feature" "devtools-mcp" "FAIL" \
      "DevTools MCP list_sessions returned empty response" "mcp-sessions.txt"
    return 1
  fi

  session_ids="$(node -e '
const raw = process.argv[1] || "";
const lines = raw.split(/\r?\n/);
const payloads = [];
for (const line of lines) {
  if (line.startsWith("data:")) {
    payloads.push(line.slice(5).trim());
  }
}
if (payloads.length === 0 && raw.trim()) {
  payloads.push(raw.trim());
}
const ids = new Set();
for (const p of payloads) {
  try {
    const obj = JSON.parse(p);
    const result = obj && obj.result;
    const content = result && Array.isArray(result.content) ? result.content : [];
    for (const item of content) {
      if (item && typeof item.text === "string") {
        try {
          const inner = JSON.parse(item.text);
          const list = Array.isArray(inner)
            ? inner
            : Array.isArray(inner && inner.result)
              ? inner.result
              : Array.isArray(inner && inner.sessions)
                ? inner.sessions
                : [];
          for (const s of list) {
            if (s && typeof s.id === "string") ids.add(s.id);
            else if (s && typeof s.session === "string") ids.add(s.session);
          }
        } catch {}
      }
    }
  } catch {}
}
for (const id of ids) console.log(id);
' "$sessions_raw" 2>/dev/null || true)"

  : > "$counts_file"
  if [ -n "$session_ids" ]; then
    for sid in $session_ids; do
      count_raw="$(mcp_call_tool "$mcp_url" "$mcp_session" "count_entries" "{\"session\":\"${sid}\"}" 3 || true)"
      printf '=== session %s ===\n%s\n' "$sid" "$count_raw" >> "$counts_file"
      if ! node -e '
const raw = process.argv[1] || "";
const forbidden = ["Failed", "LayerFailed", "CommandDropped", "SendDropped"];
const lines = raw.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim());
const payloads = lines.length > 0 ? lines : [raw.trim()];
for (const p of payloads) {
  if (!p) continue;
  try {
    const obj = JSON.parse(p);
    const texts = (obj && obj.result && Array.isArray(obj.result.content) ? obj.result.content : [])
      .filter((c) => c && typeof c.text === "string")
      .map((c) => c.text);
    for (const t of texts) {
      try {
        const parsed = JSON.parse(t);
        const scan = (node) => {
          if (!node || typeof node !== "object") return;
          for (const key of Object.keys(node)) {
            if (forbidden.includes(key) && typeof node[key] === "number" && node[key] > 0) {
              process.exit(1);
            }
            scan(node[key]);
          }
        };
        scan(parsed);
      } catch {}
    }
  } catch {}
}
' "$count_raw" 2>/dev/null; then
        check_ok=1
      fi
    done
  else
    printf 'No active sessions recorded yet; MCP handshake and list_sessions succeeded.\n' > "$counts_file"
  fi

  if [ "$check_ok" -ne 0 ]; then
    record_summary "$bundle_dir" "$stage" "$feature" "devtools-mcp-counts" "FAIL" \
      "Non-zero Failed/LayerFailed/CommandDropped/SendDropped entry count in DevTools MCP" "mcp-counts.txt"
    return 1
  fi

  record_summary "$bundle_dir" "$stage" "$feature" "devtools-mcp" "PASS" \
    "Streamable HTTP MCP initialize + list_sessions + zero error counts" "mcp-counts.txt"
  return 0
}

cmd_drive() {
  if [ "$#" -lt 1 ]; then
    echo "Error: 'drive' requires a <feature> argument (e.g. stage-a, stage-b, showcase-and-theming, auth-and-rbac, observability-and-headers, all)." >&2
    return 2
  fi

  local feature="$1"
  local web_url="http://${WEB_HOST}:${WEB_PORT}"
  local active_stage
  local stage
  local bundle_dir
  local failures=0

  case "$feature" in
    stage-a|stage-b|showcase-and-theming|auth-and-rbac|live-tasks|files-upload-and-download|observability-and-headers|all)
      ;;
    *)
      echo "Error: Unknown feature '${feature}'." >&2
      usage >&2
      return 2
      ;;
  esac

  if [ "$feature" = "all" ]; then
    local stage_rc=0
    cmd_launch stage-a
    if ! cmd_doctor stage-a || ! cmd_drive stage-a; then
      stage_rc=1
    fi
    cmd_cleanup
    if [ "$stage_rc" -ne 0 ]; then
      return "$stage_rc"
    fi

    if [ ! -f "${VERIFY_ROOT}/dist/server/index.js" ] || [ ! -f "${VERIFY_ROOT}/dist/client/index.html" ]; then
      (cd "$VERIFY_ROOT" && pnpm build)
    fi

    cmd_launch stage-b
    if ! cmd_doctor stage-b || ! cmd_drive stage-b; then
      stage_rc=1
    fi
    cmd_cleanup
    return "$stage_rc"
  fi

  ensure_private_state_dir
  active_stage="$(read_recorded_stage)"
  case "$feature" in
    stage-a)
      stage="stage-a"
      ;;
    stage-b)
      stage="stage-b"
      ;;
    *)
      stage="${active_stage:-stage-a}"
      ;;
  esac

  bundle_dir="$(create_evidence_bundle "$feature")"
  echo "Driving feature='${feature}' stage='${stage}' -> evidence=${bundle_dir}"

  case "$feature" in
    stage-a)
      probe_http_health "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_showcase_ssr "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_workbench "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_otlp_unconfigured "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_protected_route_with_cookie_jar "$bundle_dir" "$stage" "$feature" "$web_url" "/tasks" || failures=$((failures + 1))
      probe_api_proxy "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_stage_a_mcp "$bundle_dir" "$stage" "$feature" || failures=$((failures + 1))
      ;;
    stage-b)
      check_zero_devtools_bytes "$bundle_dir" "$stage" "$feature" || failures=$((failures + 1))
      probe_http_health "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_showcase_ssr "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_workbench "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_otlp_unconfigured "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_protected_route_with_cookie_jar "$bundle_dir" "$stage" "$feature" "$web_url" "/tasks" || failures=$((failures + 1))
      probe_api_proxy "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      ;;
    showcase-and-theming)
      probe_showcase_ssr "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_workbench "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      if [ "$stage" = "stage-a" ]; then
        probe_stage_a_mcp "$bundle_dir" "$stage" "$feature" || failures=$((failures + 1))
      fi
      ;;
    auth-and-rbac)
      probe_protected_route_with_cookie_jar "$bundle_dir" "$stage" "$feature" "$web_url" "/tasks" || failures=$((failures + 1))
      probe_protected_route_with_cookie_jar "$bundle_dir" "$stage" "$feature" "$web_url" "/files" || failures=$((failures + 1))
      probe_api_proxy "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      ;;
    live-tasks)
      probe_protected_route_with_cookie_jar "$bundle_dir" "$stage" "$feature" "$web_url" "/tasks" || failures=$((failures + 1))
      probe_api_proxy "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      if [ "$stage" = "stage-a" ]; then
        probe_stage_a_mcp "$bundle_dir" "$stage" "$feature" || failures=$((failures + 1))
      fi
      ;;
    files-upload-and-download)
      probe_protected_route_with_cookie_jar "$bundle_dir" "$stage" "$feature" "$web_url" "/files" || failures=$((failures + 1))
      probe_api_proxy "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      if [ "$stage" = "stage-a" ]; then
        probe_stage_a_mcp "$bundle_dir" "$stage" "$feature" || failures=$((failures + 1))
      fi
      ;;
    observability-and-headers)
      check_zero_devtools_bytes "$bundle_dir" "$stage" "$feature" || failures=$((failures + 1))
      probe_http_health "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_showcase_ssr "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_otlp_unconfigured "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      probe_api_proxy "$bundle_dir" "$stage" "$feature" "$web_url" || failures=$((failures + 1))
      ;;
  esac

  echo "Evidence bundle written to ${bundle_dir} (summary.tsv, summary.md)."
  if [ "$failures" -gt 0 ]; then
    echo "Drive '${feature}' failed with ${failures} failing check(s)." >&2
    return 1
  fi

  echo "Drive '${feature}' passed."
  return 0
}

is_positive_int() {
  case "${1:-}" in
    ""|*[!0-9]*)
      return 1
      ;;
    0)
      return 1
      ;;
    *)
      return 0
      ;;
  esac
}

current_shell_pgid() {
  ps -o pgid= -p "$$" 2>/dev/null | tr -d '[:space:]' || true
}

terminate_pgid() {
  local pgid="$1"
  local pid="${2:-}"
  local self_pgid
  local i

  if ! is_positive_int "$pgid" || [ "$pgid" -le 1 ]; then
    return 0
  fi

  self_pgid="$(current_shell_pgid)"
  if [ -n "$self_pgid" ] && [ "$pgid" = "$self_pgid" ]; then
    if is_positive_int "$pid" && [ "$pid" != "$$" ]; then
      kill -TERM "$pid" 2>/dev/null || true
    fi
    return 0
  fi

  if ! kill -0 -- "-${pgid}" 2>/dev/null; then
    return 0
  fi

  kill -TERM -- "-${pgid}" 2>/dev/null || true

  i=0
  while [ "$i" -lt 30 ]; do
    if ! kill -0 -- "-${pgid}" 2>/dev/null; then
      return 0
    fi
    sleep 0.1
    i=$((i + 1))
  done

  if kill -0 -- "-${pgid}" 2>/dev/null; then
    kill -KILL -- "-${pgid}" 2>/dev/null || true
    i=0
    while [ "$i" -lt 10 ]; do
      if ! kill -0 -- "-${pgid}" 2>/dev/null; then
        break
      fi
      sleep 0.1
      i=$((i + 1))
    done
  fi
}

cmd_cleanup() {
  local pgid_file
  local pid_file
  local pgid
  local pid

  if [ -d "$VERIFY_STATE_DIR" ]; then
    for pgid_file in "${VERIFY_STATE_DIR}"/*.pgid; do
      if [ ! -f "$pgid_file" ]; then
        continue
      fi
      pgid="$(tr -d '[:space:]' < "$pgid_file" 2>/dev/null || true)"
      pid_file="${pgid_file%.pgid}.pid"
      pid=""
      if [ -f "$pid_file" ]; then
        pid="$(tr -d '[:space:]' < "$pid_file" 2>/dev/null || true)"
      fi
      if is_positive_int "$pgid"; then
        terminate_pgid "$pgid" "$pid"
        echo "Stopped recorded process group ${pgid}."
      fi
    done

    if [ -n "$VERIFY_STATE_DIR" ] \
      && [ "$VERIFY_STATE_DIR" != "/" ] \
      && [ "$VERIFY_STATE_DIR" != "${HOME:-}" ] \
      && [ "$VERIFY_STATE_DIR" != "$VERIFY_ROOT" ] \
      && [ "$VERIFY_STATE_DIR" != "$VERIFY_EVIDENCE_DIR" ]; then
      rm -rf -- "$VERIFY_STATE_DIR"
    fi
  fi

  echo "Cleanup complete. Evidence preserved in ${VERIFY_EVIDENCE_DIR}."
  return 0
}

main() {
  if [ "$#" -lt 1 ]; then
    usage >&2
    exit 2
  fi

  local subcommand="$1"
  shift

  case "$subcommand" in
    -h|--help|help)
      usage
      ;;
    launch)
      cmd_launch "$@"
      ;;
    doctor)
      cmd_doctor "$@"
      ;;
    drive)
      cmd_drive "$@"
      ;;
    cleanup)
      cmd_cleanup "$@"
      ;;
    *)
      echo "Error: Unknown subcommand '${subcommand}'." >&2
      usage >&2
      exit 2
      ;;
  esac
}

main "$@"
