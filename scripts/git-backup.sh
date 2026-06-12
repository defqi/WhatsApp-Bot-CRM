#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PROJECT_DIR="${PROJECT_DIR:-$DEFAULT_PROJECT_DIR}"
BRANCH="${BRANCH:-main}"

cd "$PROJECT_DIR"

if [ ! -d .git ]; then
  echo "no_git_repo"
  exit 2
fi

if ! git remote get-url origin >/dev/null 2>&1; then
  echo "no_origin_remote"
  exit 3
fi

git add -A

if git diff --cached --quiet; then
  echo "no_changes"
  exit 0
fi

msg="backup: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
git commit -m "$msg" >/dev/null

git push origin "$BRANCH"
echo "pushed"
