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
  git_common_dir="$(cd "${git_common_dir}" && pwd -P)"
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

  if [ -z "$slug" ] || ! [[ "$slug" =~ $slug_re ]]; then
    printf 'Error: invalid worktree slug "%s" (must match %s)\n' "$slug" "$slug_re" >&2
    exit 1
  fi
}

slugify() {
  printf '%s' "$1" \
    | LC_ALL=C sed -E 's/[^A-Za-z0-9._-]+/-/g; s/-+/-/g; s/^-+//; s/-+$//'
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
  local slug
  if [ $# -ge 3 ]; then
    slug="$3"
  else
    slug="$(slugify "$branch")"
  fi

  validate_slug "$slug"

  local target_dir="${WORKTREES_DIR}/${slug}"
  if [ -e "${target_dir}" ] || [ -L "${target_dir}" ]; then
    printf 'Error: worktree path already exists: %s\n' "${target_dir}" >&2
    exit 1
  fi

  mkdir -p "${WORKTREES_DIR}"

  if git show-ref --verify --quiet "refs/heads/${branch}"; then
    if [ $# -lt 2 ]; then
      git worktree add "${target_dir}" "${branch}" >&2
    else
      printf 'Error: branch "%s" already exists; omit [base] to check it out\n' "${branch}" >&2
      exit 1
    fi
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

  validate_slug "$slug"

  local target_dir="${WORKTREES_DIR}/${slug}"
  if [ -e "${target_dir}" ] || [ -L "${target_dir}" ]; then
    printf 'Error: worktree path already exists: %s\n' "${target_dir}" >&2
    exit 1
  fi

  mkdir -p "${WORKTREES_DIR}"

  git worktree add --detach "${target_dir}" "${base}" >&2
  link_node_modules "${target_dir}"
  printf '%s\n' "${target_dir}"
}

cmd_rm() {
  local force=0
  local -a slugs=()

  while [ $# -gt 0 ]; do
    case "$1" in
      -f|--force)
        force=1
        shift
        ;;
      --)
        shift
        while [ $# -gt 0 ]; do
          slugs+=("$1")
          shift
        done
        ;;
      *)
        slugs+=("$1")
        shift
        ;;
    esac
  done

  if [ "${#slugs[@]}" -lt 1 ]; then
    printf 'Error: rm requires at least one <slug>\n' >&2
    usage >&2
    exit 1
  fi

  local slug target_dir
  for slug in "${slugs[@]}"; do
    validate_slug "$slug"
    target_dir="${WORKTREES_DIR}/${slug}"
    if [ ! -e "${target_dir}" ] && [ ! -L "${target_dir}" ]; then
      printf 'Error: worktree does not exist: %s\n' "${target_dir}" >&2
      exit 1
    fi
  done

  for slug in "${slugs[@]}"; do
    target_dir="${WORKTREES_DIR}/${slug}"
    if [ -L "${target_dir}/node_modules" ]; then
      rm -- "${target_dir}/node_modules"
    fi
    if [ "${force}" -eq 1 ]; then
      git -C "${REPO_ROOT}" worktree remove --force "${target_dir}"
    else
      git -C "${REPO_ROOT}" worktree remove "${target_dir}"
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
