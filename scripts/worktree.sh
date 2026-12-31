#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/worktree.sh <command> [args...]

Commands:
  add <branch> [base] [slug]   Create a worktree at .worktrees/<slug> on <branch>
  detach <slug> [base]         Create a detached worktree at .worktrees/<slug>
  rm [-f|--force] <slug>...    Remove worktree(s) from .worktrees/<slug> safely
  help                         Show this help message
EOF
}

resolve_repo_paths() {
  local git_common_dir
  if ! git_common_dir="$(git rev-parse --git-common-dir 2>/dev/null)"; then
    printf 'Error: must be run inside a git repository\n' >&2
    exit 1
  fi
  git_common_dir="$(CDPATH='' cd -- "${git_common_dir}" && pwd -P)"
  REPO_ROOT="$(dirname "${git_common_dir}")"
  WORKTREES_DIR="${REPO_ROOT}/.worktrees"
}

validate_slug() {
  local slug="$1"
  local slug_re='^[A-Za-z0-9][A-Za-z0-9._-]*$'

  case "$slug" in
    *$'\n'*)
      printf 'Error: invalid worktree slug "%s" (must match %s)\n' "$slug" "$slug_re" >&2
      exit 1
      ;;
  esac

  if [ -z "$slug" ] || ! (LC_ALL=C; [[ "$slug" =~ $slug_re ]]); then
    printf 'Error: invalid worktree slug "%s" (must match %s)\n' "$slug" "$slug_re" >&2
    exit 1
  fi
}

validate_ref_arg() {
  local label="$1"
  local value="$2"
  case "$value" in
    -*)
      printf 'Error: %s must not start with "-": %s\n' "$label" "$value" >&2
      exit 1
      ;;
  esac
}

slugify() {
  printf '%s' "$1" \
    | LC_ALL=C sed -E 's/[^A-Za-z0-9._-]+/-/g; s/-+/-/g; s/^-+//; s/-+$//'
}

prepare_worktree_dir() {
  local slug="$1"
  validate_slug "$slug"

  local target_dir="${WORKTREES_DIR}/${slug}"
  if [ -e "${target_dir}" ] || [ -L "${target_dir}" ]; then
    printf 'Error: worktree path already exists: %s\n' "${target_dir}" >&2
    exit 1
  fi

  mkdir -p "${WORKTREES_DIR}"
  PREPARED_WORKTREE_DIR="${target_dir}"
}

is_registered_worktree() {
  local target_dir="$1"
  local target_real
  if ! target_real="$(CDPATH='' cd -- "${target_dir}" 2>/dev/null && pwd -P)"; then
    return 1
  fi

  local line wt_path wt_real
  while IFS= read -r line; do
    case "$line" in
      "worktree "*)
        wt_path="${line#worktree }"
        if wt_real="$(CDPATH='' cd -- "${wt_path}" 2>/dev/null && pwd -P)"; then
          if [ "${wt_real}" = "${target_real}" ]; then
            return 0
          fi
        fi
        ;;
    esac
  done < <(git -C "${REPO_ROOT}" worktree list --porcelain)

  return 1
}

link_node_modules() {
  local target_dir="$1"
  if [ -d "${REPO_ROOT}/node_modules" ] && [ ! -e "${target_dir}/node_modules" ] && [ ! -L "${target_dir}/node_modules" ]; then
    ln -s "${REPO_ROOT}/node_modules" "${target_dir}/node_modules"
  fi
}

cmd_add() {
  if [ $# -lt 1 ]; then
    printf 'Error: add requires <branch>\n' >&2
    usage >&2
    exit 1
  fi

  local branch="$1"
  local base="${2:-HEAD}"
  local has_base=0
  if [ $# -ge 2 ]; then
    has_base=1
  fi

  validate_ref_arg "branch" "${branch}"
  validate_ref_arg "base" "${base}"

  local slug
  if [ $# -ge 3 ]; then
    slug="$3"
  else
    slug="$(slugify "$branch")"
  fi

  local branch_exists=0
  if git show-ref --verify --quiet "refs/heads/${branch}"; then
    branch_exists=1
    if [ "${has_base}" -eq 1 ]; then
      printf 'Error: branch "%s" already exists; omit [base] to check it out\n' "${branch}" >&2
      exit 1
    fi
  fi

  prepare_worktree_dir "$slug"
  local target_dir="${PREPARED_WORKTREE_DIR}"

  if [ "${branch_exists}" -eq 1 ]; then
    git worktree add "${target_dir}" "${branch}" >&2
  else
    git worktree add -b "${branch}" "${target_dir}" "${base}" >&2
  fi

  link_node_modules "${target_dir}"
  printf '%s\n' "${target_dir}"
}

cmd_detach() {
  if [ $# -lt 1 ]; then
    printf 'Error: detach requires <slug>\n' >&2
    usage >&2
    exit 1
  fi

  local slug="$1"
  local base="${2:-HEAD}"

  validate_ref_arg "base" "${base}"
  prepare_worktree_dir "$slug"
  local target_dir="${PREPARED_WORKTREE_DIR}"

  git worktree add --detach "${target_dir}" "${base}" >&2
  link_node_modules "${target_dir}"
  printf '%s\n' "${target_dir}"
}

cmd_rm() {
  local force=0
  local -a raw_slugs=()

  while [ $# -gt 0 ]; do
    case "$1" in
      -f|--force)
        force=1
        shift
        ;;
      --)
        shift
        while [ $# -gt 0 ]; do
          raw_slugs+=("$1")
          shift
        done
        ;;
      -*)
        printf 'Error: unknown option for rm: %s\n' "$1" >&2
        usage >&2
        exit 1
        ;;
      *)
        raw_slugs+=("$1")
        shift
        ;;
    esac
  done

  if [ "${#raw_slugs[@]}" -lt 1 ]; then
    printf 'Error: rm requires at least one <slug>\n' >&2
    usage >&2
    exit 1
  fi

  # Deduplicate slugs while preserving order (Bash 3.2 compatible).
  local -a slugs=()
  local slug existing seen
  for slug in "${raw_slugs[@]}"; do
    seen=0
    if [ "${#slugs[@]}" -gt 0 ]; then
      for existing in "${slugs[@]}"; do
        if [ "${existing}" = "${slug}" ]; then
          seen=1
          break
        fi
      done
    fi
    if [ "${seen}" -eq 0 ]; then
      slugs+=("${slug}")
    fi
  done

  local target_dir dirty_status
  for slug in "${slugs[@]}"; do
    validate_slug "$slug"
    target_dir="${WORKTREES_DIR}/${slug}"
    if [ -L "${target_dir}" ]; then
      printf 'Error: refusing to remove symlinked worktree path: %s\n' "${target_dir}" >&2
      exit 1
    fi
    if [ ! -e "${target_dir}" ]; then
      printf 'Error: worktree does not exist: %s\n' "${target_dir}" >&2
      exit 1
    fi
    if ! is_registered_worktree "${target_dir}"; then
      printf 'Error: path is not a registered git worktree: %s\n' "${target_dir}" >&2
      exit 1
    fi
    if [ "${force}" -eq 0 ]; then
      dirty_status="$(git -C "${target_dir}" status --porcelain)"
      if [ -n "${dirty_status}" ]; then
        printf 'Error: worktree "%s" has uncommitted changes (use -f/--force to remove)\n' "${slug}" >&2
        exit 1
      fi
    fi
  done

  local nm_path nm_target had_repo_nm_link rm_ok
  for slug in "${slugs[@]}"; do
    target_dir="${WORKTREES_DIR}/${slug}"
    nm_path="${target_dir}/node_modules"
    had_repo_nm_link=0
    if [ -L "${nm_path}" ]; then
      nm_target="$(readlink "${nm_path}")"
      if [ "${nm_target}" = "${REPO_ROOT}/node_modules" ]; then
        had_repo_nm_link=1
      fi
      rm -- "${nm_path}"
    fi

    rm_ok=0
    if [ "${force}" -eq 1 ]; then
      if git -C "${REPO_ROOT}" worktree remove --force "${target_dir}"; then
        rm_ok=1
      fi
    else
      if git -C "${REPO_ROOT}" worktree remove "${target_dir}"; then
        rm_ok=1
      fi
    fi

    if [ "${rm_ok}" -eq 0 ]; then
      if [ "${had_repo_nm_link}" -eq 1 ] && [ -d "${target_dir}" ] && [ ! -e "${nm_path}" ] && [ ! -L "${nm_path}" ]; then
        ln -s "${REPO_ROOT}/node_modules" "${nm_path}"
      fi
      exit 1
    fi
  done

  git -C "${REPO_ROOT}" worktree prune
}

if [ $# -lt 1 ]; then
  usage >&2
  exit 1
fi

subcommand="$1"
shift

case "${subcommand}" in
  -h|--help|help)
    usage
    exit 0
    ;;
  add)
    resolve_repo_paths
    cmd_add "$@"
    ;;
  detach)
    resolve_repo_paths
    cmd_detach "$@"
    ;;
  rm)
    resolve_repo_paths
    cmd_rm "$@"
    ;;
  *)
    printf 'Error: unknown subcommand "%s"\n' "${subcommand}" >&2
    usage >&2
    exit 1
    ;;
esac
