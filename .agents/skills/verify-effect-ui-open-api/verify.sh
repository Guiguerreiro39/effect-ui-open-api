#!/usr/bin/env bash
set -euo pipefail

# Bash 3.2-safe Verification Harness for effect-ui-open-api.
# Orchestrates Stage A (vite dev + @effect/ui-devtools MCP) and Stage B
# (uninstrumented production server dist/server/index.js).

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
VERIFY_ROOT="${VERIFY_ROOT:-$(cd "${SCRIPT_DIR}/../../.." && pwd)}"

ENV_WEB_HOST_SET=0
if [ -n "${WEB_HOST+x}" ]; then ENV_WEB_HOST_SET=1; fi
ENV_WEB_PORT_SET=0
if [ -n "${WEB_PORT+x}" ]; then ENV_WEB_PORT_SET=1; fi
ENV_DEVTOOLS_PORT_SET=0
if [ -n "${DEVTOOLS_PORT+x}" ]; then ENV_DEVTOOLS_PORT_SET=1; fi
ENV_API_URL_SET=0
if [ -n "${API_URL+x}" ] || [ -n "${API_INTERNAL_URL+x}" ]; then ENV_API_URL_SET=1; fi

WEB_HOST="${WEB_HOST:-127.0.0.1}"
WEB_PORT="${WEB_PORT:-3000}"
# @effect/ui-devtools DevToolsServer listens strictly on loopback 127.0.0.1 (port only).
DEVTOOLS_HOST="127.0.0.1"
DEVTOOLS_PORT="${DEVTOOLS_PORT:-4774}"
API_URL="${API_URL:-${API_INTERNAL_URL:-http://127.0.0.1:9999}}"
VERIFY_REQUIRE_API="${VERIFY_REQUIRE_API:-0}"
VERIFY_EVIDENCE_DIR="${VERIFY_EVIDENCE_DIR:-${VERIFY_ROOT}/.verification}"
VERIFY_STATE_DIR="${VERIFY_STATE_DIR:-${VERIFY_EVIDENCE_DIR}/.state}"
VERIFY_TIMEOUT_SECONDS="${VERIFY_TIMEOUT_SECONDS:-30}"

# Drive-scoped context set inside cmd_drive before running probes.
DRIVE_BUNDLE_DIR=""
DRIVE_STAGE=""
DRIVE_FEATURE=""
DRIVE_WEB_URL=""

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
  DEVTOOLS_PORT           Default: 4774 (always bound on loopback 127.0.0.1)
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

curl_http_status() {
  local code=""
  code="$(curl -sS -w '%{http_code}' "$@" 2>/dev/null || true)"
  code="$(printf '%s' "$code" | tr -d '\r\n')"
  printf '%s' "${code:-000}"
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

# Unified fail-closed Streamable HTTP SSE/JSON-RPC response parser.
# Modes:
#   validate     - exits 0 iff at least one valid non-error JSON-RPC result exists
#   sessions     - validates envelope and prints extracted session IDs (one per line)
#   check-counts - validates envelope, parses count payloads, and fails on any
#                  non-zero Failed/LayerFailed/CommandDropped/SendDropped counter
mcp_parse_response() {
  local mode="$1"
  local raw="$2"
  node -e '
const mode = process.argv[1];
const raw = process.argv[2] || "";
const trimmed = raw.trim();
if (!trimmed) {
  process.exit(1);
}

const ssePayloads = [];
for (const line of raw.split(/\r?\n/)) {
  if (line.startsWith("data:")) {
    const payload = line.slice(5).trim();
    if (payload) ssePayloads.push(payload);
  }
}
const payloads = ssePayloads.length > 0 ? ssePayloads : [trimmed];
const results = [];

for (const payload of payloads) {
  let obj;
  try {
    obj = JSON.parse(payload);
  } catch {
    process.exit(1);
  }
  if (!obj || typeof obj !== "object") {
    process.exit(1);
  }
  if (obj.error !== undefined && obj.error !== null) {
    process.exit(1);
  }
  if (obj.result !== undefined && obj.result !== null) {
    if (typeof obj.result === "object" && obj.result.isError === true) {
      process.exit(1);
    }
    results.push(obj.result);
  }
}

if (results.length === 0) {
  process.exit(1);
}

if (mode === "validate") {
  process.exit(0);
}

const contentTexts = [];
const structuredPayloads = [];
for (const res of results) {
  if (res && typeof res === "object") {
    if (Array.isArray(res.content)) {
      for (const item of res.content) {
        if (item && typeof item.text === "string") {
          contentTexts.push(item.text);
        }
      }
    }
    if (res.structuredContent && typeof res.structuredContent === "object") {
      structuredPayloads.push(res.structuredContent);
    }
  }
}

if (mode === "sessions") {
  const ids = new Set();
  const extractFromValue = (val) => {
    const list = Array.isArray(val)
      ? val
      : Array.isArray(val && val.result)
        ? val.result
        : Array.isArray(val && val.sessions)
          ? val.sessions
          : [];
    for (const s of list) {
      if (s && typeof s.id === "string") ids.add(s.id);
      else if (s && typeof s.session === "string") ids.add(s.session);
    }
  };
  for (const text of contentTexts) {
    try {
      extractFromValue(JSON.parse(text));
    } catch {
      process.exit(1);
    }
  }
  for (const structured of structuredPayloads) {
    extractFromValue(structured);
  }
  for (const id of ids) console.log(id);
  process.exit(0);
}

if (mode === "check-counts") {
  const forbidden = ["Failed", "LayerFailed", "CommandDropped", "SendDropped"];
  const scan = (node) => {
    if (!node || typeof node !== "object") return;
    for (const key of Object.keys(node)) {
      if (forbidden.includes(key) && typeof node[key] === "number" && node[key] > 0) {
        process.exit(1);
      }
      scan(node[key]);
    }
  };
  let checkedPayloads = 0;
  for (const text of contentTexts) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      process.exit(1);
    }
    if (!parsed || typeof parsed !== "object") {
      process.exit(1);
    }
    checkedPayloads += 1;
    scan(parsed);
  }
  for (const structured of structuredPayloads) {
    checkedPayloads += 1;
    scan(structured);
  }
  if (checkedPayloads === 0) {
    process.exit(1);
  }
  process.exit(0);
}

process.exit(1);
' "$mode" "$raw" 2>/dev/null
}

print_log_tail() {
  local log_file="$1"
  if [ -f "$log_file" ]; then
    echo "--- Last 40 lines of ${log_file} ---" >&2
    tail -n 40 "$log_file" >&2 || true
    echo "--- End of log tail ---" >&2
  fi
}

read_stage_env_key() {
  local key="$1"
  if [ -f "${VERIFY_STATE_DIR}/stage.env" ]; then
    awk -F= -v k="$key" '$1==k { sub(/^[^=]*=/, ""); print; exit }' "${VERIFY_STATE_DIR}/stage.env" 2>/dev/null || true
  fi
}

apply_recorded_stage_defaults() {
  local val=""
  if [ ! -f "${VERIFY_STATE_DIR}/stage.env" ]; then
    return 0
  fi
  if [ "$ENV_WEB_HOST_SET" -eq 0 ]; then
    val="$(read_stage_env_key "WEB_HOST")"
    if [ -n "$val" ]; then WEB_HOST="$val"; fi
  fi
  if [ "$ENV_WEB_PORT_SET" -eq 0 ]; then
    val="$(read_stage_env_key "WEB_PORT")"
    if [ -n "$val" ]; then WEB_PORT="$val"; fi
  fi
  if [ "$ENV_DEVTOOLS_PORT_SET" -eq 0 ]; then
    val="$(read_stage_env_key "DEVTOOLS_PORT")"
    if [ -n "$val" ]; then DEVTOOLS_PORT="$val"; fi
  fi
  if [ "$ENV_API_URL_SET" -eq 0 ]; then
    val="$(read_stage_env_key "API_URL")"
    if [ -n "$val" ]; then API_URL="$val"; fi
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

cmd_doctor() {
  local requested_stage="${1:-auto}"
  local stage="$requested_stage"
  local web_url
  local mcp_url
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

  apply_recorded_stage_defaults
  web_url="http://${WEB_HOST}:${WEB_PORT}"
  mcp_url="http://${DEVTOOLS_HOST}:${DEVTOOLS_PORT}/mcp"

  if [ "$stage" = "auto" ]; then
    stage="$(read_stage_env_key "VERIFY_ACTIVE_STAGE")"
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
  api_code="$(curl_http_status --max-time 3 -o /dev/null "${API_URL}/health")"
  if [ "$api_code" = "200" ]; then
    echo "[PASS] API GET ${API_URL}/health: 200 ok"
  elif [ "$VERIFY_REQUIRE_API" = "1" ]; then
    echo "[FAIL] API GET ${API_URL}/health: status=${api_code} (VERIFY_REQUIRE_API=1)" >&2
    failures=$((failures + 1))
  else
    echo "[WARN] API GET ${API_URL}/health: offline (status=${api_code}); continuing because VERIFY_REQUIRE_API=0"
  fi

  # 5. Stage A DevTools MCP probe (no Origin header, fail-closed JSON-RPC validation)
  if [ "$stage" = "stage-a" ]; then
    mcp_session="$(mcp_initialize_session "$mcp_url" || true)"
    if [ -n "$mcp_session" ]; then
      if mcp_sessions_out="$(mcp_call_tool "$mcp_url" "$mcp_session" "list_sessions" "{}" 2)" \
        && mcp_parse_response "validate" "$mcp_sessions_out"; then
        echo "[PASS] DevTools MCP ${mcp_url}: initialize + list_sessions ok"
      else
        echo "[FAIL] DevTools MCP ${mcp_url}: list_sessions failed or returned JSON-RPC error" >&2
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

save_redacted_headers() {
  local raw_hdr="$1"
  local dest_hdr="$2"
  if [ -f "$raw_hdr" ]; then
    redact_headers < "$raw_hdr" > "$dest_hdr" 2>/dev/null || : > "$dest_hdr"
    rm -f "$raw_hdr"
  else
    : > "$dest_hdr"
  fi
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
  local check_name="$1"
  local status="$2"
  local detail="$3"
  local artifact="${4:--}"
  local now
  local safe_detail

  now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  safe_detail="$(printf '%s' "$detail" | tr '\t\r\n|' '    ')"
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$now" "$DRIVE_STAGE" "$DRIVE_FEATURE" "$check_name" "$status" "$safe_detail" "$artifact" \
    >> "${DRIVE_BUNDLE_DIR}/summary.tsv"
  printf '| %s | %s | %s | `%s` | **%s** | %s | `%s` |\n' \
    "$now" "$DRIVE_STAGE" "$DRIVE_FEATURE" "$check_name" "$status" "$safe_detail" "$artifact" \
    >> "${DRIVE_BUNDLE_DIR}/summary.md"

  if [ "$status" = "FAIL" ]; then
    echo "[FAIL] (${DRIVE_STAGE}/${DRIVE_FEATURE}) ${check_name}: ${safe_detail}" >&2
  else
    echo "[${status}] (${DRIVE_STAGE}/${DRIVE_FEATURE}) ${check_name}: ${safe_detail}"
  fi
}

check_zero_devtools_bytes() {
  local out_file="${DRIVE_BUNDLE_DIR}/devtools-zero-bytes.txt"
  local client_dir="${VERIFY_ROOT}/dist/client"
  local server_dir="${VERIFY_ROOT}/dist/server"
  local grep_status=0

  if [ ! -d "$client_dir" ] || [ ! -d "$server_dir" ]; then
    printf 'MISSING: dist/client or dist/server not found under %s\n' "$VERIFY_ROOT" > "$out_file"
    record_summary "devtools-zero-bytes" "FAIL" \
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
    record_summary "devtools-zero-bytes" "PASS" \
      "0 bytes of @effect/ui-devtools or /__workbench/ in dist/client and dist/server" "devtools-zero-bytes.txt"
    return 0
  fi

  record_summary "devtools-zero-bytes" "FAIL" \
    "Found forbidden @effect/ui-devtools or /__workbench/ bytes in dist/" "devtools-zero-bytes.txt"
  return 1
}

probe_http_health() {
  local raw_hdr="${VERIFY_STATE_DIR}/tmp-health.headers"
  local body_file="${DRIVE_BUNDLE_DIR}/health.json"
  local hdr_file="${DRIVE_BUNDLE_DIR}/health.headers"
  local code

  code="$(curl_http_status --max-time 5 -D "$raw_hdr" -o "$body_file" "${DRIVE_WEB_URL}/health")"
  save_redacted_headers "$raw_hdr" "$hdr_file"

  if [ "$code" = "200" ] \
    && grep -q '"status":"ok"' "$body_file" 2>/dev/null \
    && grep -qi 'cache-control:.*no-store' "$hdr_file" 2>/dev/null; then
    record_summary "health" "PASS" \
      "HTTP 200 ok with cache-control no-store" "health.json"
    return 0
  fi

  record_summary "health" "FAIL" \
    "Unexpected /health response (status=${code})" "health.json"
  return 1
}

probe_showcase_ssr() {
  local req_id="req_verify_showcase_37"
  local raw_hdr="${VERIFY_STATE_DIR}/tmp-showcase.headers"
  local body_file="${DRIVE_BUNDLE_DIR}/showcase.html"
  local hdr_file="${DRIVE_BUNDLE_DIR}/showcase.headers"
  local code

  code="$(curl_http_status --max-time 10 -H "X-Request-Id: ${req_id}" -D "$raw_hdr" -o "$body_file" "${DRIVE_WEB_URL}/showcase")"
  save_redacted_headers "$raw_hdr" "$hdr_file"

  if [ "$code" = "200" ] \
    && grep -qi '<!doctype html>' "$body_file" 2>/dev/null \
    && grep -qi "x-request-id:.*${req_id}" "$hdr_file" 2>/dev/null \
    && ! grep -q 'session\.token' "$body_file" 2>/dev/null; then
    if [ "$DRIVE_STAGE" = "stage-b" ] && ! grep -qi 'cache-control:.*private.*no-store' "$hdr_file" 2>/dev/null; then
      record_summary "showcase-ssr" "FAIL" \
        "Stage B /showcase missing cache-control: private, no-store" "showcase.headers"
      return 1
    fi
    record_summary "showcase-ssr" "PASS" \
      "HTTP 200 SSR HTML with echoed X-Request-Id and zero session.token leak" "showcase.headers"
    return 0
  fi

  record_summary "showcase-ssr" "FAIL" \
    "Unexpected /showcase response (status=${code})" "showcase.headers"
  return 1
}

probe_workbench() {
  local body_file="${DRIVE_BUNDLE_DIR}/workbench.html"
  local code

  code="$(curl_http_status -L --max-time 5 -o "$body_file" "${DRIVE_WEB_URL}/__workbench/")"
  if [ "$DRIVE_STAGE" = "stage-a" ]; then
    if [ "$code" = "200" ] && grep -qi '<!doctype html>' "$body_file" 2>/dev/null; then
      record_summary "workbench" "PASS" \
        "Stage A /__workbench/ served HTTP 200 HTML" "workbench.html"
      return 0
    fi
    record_summary "workbench" "FAIL" \
      "Stage A /__workbench/ expected HTTP 200, got ${code}" "workbench.html"
    return 1
  else
    if [ "$code" = "404" ] && ! grep -q '/@effect-ui/workbench' "$body_file" 2>/dev/null; then
      record_summary "workbench-disabled-prod" "PASS" \
        "Stage B /__workbench/ returned HTTP 404 (disabled in prod)" "workbench.html"
      return 0
    fi
    record_summary "workbench-disabled-prod" "FAIL" \
      "Stage B /__workbench/ expected HTTP 404, got ${code}" "workbench.html"
    return 1
  fi
}

probe_otlp_unconfigured() {
  local code

  code="$(curl_http_status --max-time 5 -o /dev/null \
    -X POST -H 'content-type: application/json' -d '{}' \
    "${DRIVE_WEB_URL}/otlp/v1/traces")"
  if [ "$code" = "404" ]; then
    record_summary "otlp-unconfigured-404" "PASS" \
      "POST /otlp/v1/traces returned HTTP 404 when OTLP endpoint unset" "-"
    return 0
  fi
  record_summary "otlp-unconfigured-404" "FAIL" \
    "POST /otlp/v1/traces expected HTTP 404, got ${code}" "-"
  return 1
}

probe_protected_route_with_cookie_jar() {
  local route_path="${1:-/tasks}"
  local cookie_jar="${VERIFY_STATE_DIR}/cookies.txt"
  local raw_hdr="${VERIFY_STATE_DIR}/tmp-protected.headers"
  local safe_name
  local hdr_file
  local code

  safe_name="$(printf '%s' "$route_path" | sed 's#^/##; s#[^A-Za-z0-9_-]#-#g')"
  hdr_file="${DRIVE_BUNDLE_DIR}/protected-${safe_name}.headers"

  code="$(curl_http_status --max-time 5 \
    -b "$cookie_jar" -c "$cookie_jar" \
    -D "$raw_hdr" -o /dev/null \
    "${DRIVE_WEB_URL}${route_path}")"
  chmod 600 "$cookie_jar" 2>/dev/null || true
  save_redacted_headers "$raw_hdr" "$hdr_file"

  if [ "$code" = "302" ] && grep -qi 'location:.*\/login' "$hdr_file" 2>/dev/null; then
    record_summary "protected-${safe_name}" "PASS" \
      "HTTP 302 redirect to /login with private cookie jar isolated in state dir" "protected-${safe_name}.headers"
    return 0
  fi

  if [ "$code" = "503" ] && [ "$VERIFY_REQUIRE_API" != "1" ]; then
    record_summary "protected-${safe_name}" "PASS" \
      "HTTP 503 fail-closed because upstream API is offline (VERIFY_REQUIRE_API=0)" "protected-${safe_name}.headers"
    return 0
  fi

  record_summary "protected-${safe_name}" "FAIL" \
    "GET ${route_path} unexpected status=${code}" "protected-${safe_name}.headers"
  return 1
}

probe_api_proxy() {
  local body_file="${DRIVE_BUNDLE_DIR}/api-health.json"
  local code

  code="$(curl_http_status --max-time 5 -o "$body_file" "${DRIVE_WEB_URL}/api/health")"
  if [ "$code" = "200" ]; then
    record_summary "api-proxy-health" "PASS" \
      "GET /api/health proxied HTTP 200 to live hono-open-api" "api-health.json"
    return 0
  fi

  if [ "$code" = "502" ] && [ "$VERIFY_REQUIRE_API" != "1" ] && grep -q '"code":"BAD_GATEWAY"' "$body_file" 2>/dev/null; then
    record_summary "api-proxy-health" "PASS" \
      "GET /api/health returned HTTP 502 BAD_GATEWAY JSON while API offline (VERIFY_REQUIRE_API=0)" "api-health.json"
    return 0
  fi

  record_summary "api-proxy-health" "FAIL" \
    "GET /api/health unexpected status=${code}" "api-health.json"
  return 1
}

probe_stage_a_mcp() {
  local mcp_url="http://${DEVTOOLS_HOST}:${DEVTOOLS_PORT}/mcp"
  local sessions_file="${DRIVE_BUNDLE_DIR}/mcp-sessions.txt"
  local counts_file="${DRIVE_BUNDLE_DIR}/mcp-counts.txt"
  local mcp_session=""
  local sessions_raw=""
  local session_ids=""
  local sid
  local count_raw=""
  local check_ok=0
  local fail_reason=""

  mcp_session="$(mcp_initialize_session "$mcp_url" || true)"
  if [ -z "$mcp_session" ]; then
    record_summary "devtools-mcp" "FAIL" \
      "Failed to initialize DevTools MCP session at ${mcp_url}" "-"
    return 1
  fi

  if ! sessions_raw="$(mcp_call_tool "$mcp_url" "$mcp_session" "list_sessions" "{}" 2)"; then
    printf '%s\n' "$sessions_raw" > "$sessions_file"
    record_summary "devtools-mcp" "FAIL" \
      "DevTools MCP list_sessions HTTP/transport call failed" "mcp-sessions.txt"
    return 1
  fi
  printf '%s\n' "$sessions_raw" > "$sessions_file"

  if ! session_ids="$(mcp_parse_response "sessions" "$sessions_raw")"; then
    record_summary "devtools-mcp" "FAIL" \
      "DevTools MCP list_sessions returned invalid or error JSON-RPC payload" "mcp-sessions.txt"
    return 1
  fi

  : > "$counts_file"
  if [ -n "$session_ids" ]; then
    for sid in $session_ids; do
      if ! count_raw="$(mcp_call_tool "$mcp_url" "$mcp_session" "count_entries" "{\"session\":\"${sid}\"}" 3)"; then
        printf '=== session %s (HTTP/transport error) ===\n%s\n' "$sid" "$count_raw" >> "$counts_file"
        check_ok=1
        fail_reason="DevTools MCP count_entries HTTP/transport call failed for session ${sid}"
        continue
      fi
      printf '=== session %s ===\n%s\n' "$sid" "$count_raw" >> "$counts_file"
      if ! mcp_parse_response "check-counts" "$count_raw"; then
        check_ok=1
        fail_reason="DevTools MCP count_entries failed validation or reported non-zero Failed/LayerFailed/CommandDropped/SendDropped for session ${sid}"
      fi
    done
  else
    printf 'No active sessions recorded yet; MCP handshake and list_sessions succeeded.\n' > "$counts_file"
  fi

  if [ "$check_ok" -ne 0 ]; then
    record_summary "devtools-mcp-counts" "FAIL" "$fail_reason" "mcp-counts.txt"
    return 1
  fi

  record_summary "devtools-mcp" "PASS" \
    "Streamable HTTP MCP initialize + list_sessions + zero error counts" "mcp-counts.txt"
  return 0
}

cmd_drive() {
  if [ "$#" -lt 1 ]; then
    echo "Error: 'drive' requires a <feature> argument (e.g. stage-a, stage-b, showcase-and-theming, auth-and-rbac, observability-and-headers, all)." >&2
    return 2
  fi

  local feature="$1"
  local active_stage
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

  apply_recorded_stage_defaults
  ensure_private_state_dir
  active_stage="$(read_stage_env_key "VERIFY_ACTIVE_STAGE")"

  DRIVE_FEATURE="$feature"
  DRIVE_WEB_URL="http://${WEB_HOST}:${WEB_PORT}"
  case "$feature" in
    stage-a)
      DRIVE_STAGE="stage-a"
      ;;
    stage-b)
      DRIVE_STAGE="stage-b"
      ;;
    *)
      DRIVE_STAGE="${active_stage:-stage-a}"
      ;;
  esac

  DRIVE_BUNDLE_DIR="$(create_evidence_bundle "$DRIVE_FEATURE")"
  echo "Driving feature='${DRIVE_FEATURE}' stage='${DRIVE_STAGE}' -> evidence=${DRIVE_BUNDLE_DIR}"

  case "$DRIVE_FEATURE" in
    stage-a)
      probe_http_health || failures=$((failures + 1))
      probe_showcase_ssr || failures=$((failures + 1))
      probe_workbench || failures=$((failures + 1))
      probe_otlp_unconfigured || failures=$((failures + 1))
      probe_protected_route_with_cookie_jar "/tasks" || failures=$((failures + 1))
      probe_api_proxy || failures=$((failures + 1))
      probe_stage_a_mcp || failures=$((failures + 1))
      ;;
    stage-b)
      check_zero_devtools_bytes || failures=$((failures + 1))
      probe_http_health || failures=$((failures + 1))
      probe_showcase_ssr || failures=$((failures + 1))
      probe_workbench || failures=$((failures + 1))
      probe_otlp_unconfigured || failures=$((failures + 1))
      probe_protected_route_with_cookie_jar "/tasks" || failures=$((failures + 1))
      probe_api_proxy || failures=$((failures + 1))
      ;;
    showcase-and-theming)
      probe_showcase_ssr || failures=$((failures + 1))
      probe_workbench || failures=$((failures + 1))
      if [ "$DRIVE_STAGE" = "stage-a" ]; then
        probe_stage_a_mcp || failures=$((failures + 1))
      fi
      ;;
    auth-and-rbac)
      probe_protected_route_with_cookie_jar "/tasks" || failures=$((failures + 1))
      probe_protected_route_with_cookie_jar "/files" || failures=$((failures + 1))
      probe_api_proxy || failures=$((failures + 1))
      ;;
    live-tasks)
      probe_protected_route_with_cookie_jar "/tasks" || failures=$((failures + 1))
      probe_api_proxy || failures=$((failures + 1))
      if [ "$DRIVE_STAGE" = "stage-a" ]; then
        probe_stage_a_mcp || failures=$((failures + 1))
      fi
      ;;
    files-upload-and-download)
      probe_protected_route_with_cookie_jar "/files" || failures=$((failures + 1))
      probe_api_proxy || failures=$((failures + 1))
      if [ "$DRIVE_STAGE" = "stage-a" ]; then
        probe_stage_a_mcp || failures=$((failures + 1))
      fi
      ;;
    observability-and-headers)
      if [ "$DRIVE_STAGE" = "stage-b" ]; then
        check_zero_devtools_bytes || failures=$((failures + 1))
      fi
      probe_http_health || failures=$((failures + 1))
      probe_showcase_ssr || failures=$((failures + 1))
      probe_otlp_unconfigured || failures=$((failures + 1))
      probe_api_proxy || failures=$((failures + 1))
      ;;
  esac

  echo "Evidence bundle written to ${DRIVE_BUNDLE_DIR} (summary.tsv, summary.md)."
  if [ "$failures" -gt 0 ]; then
    echo "Drive '${DRIVE_FEATURE}' failed with ${failures} failing check(s)." >&2
    return 1
  fi

  echo "Drive '${DRIVE_FEATURE}' passed."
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
