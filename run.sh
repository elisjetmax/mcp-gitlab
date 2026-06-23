#!/usr/bin/env bash
#
# Run the gitlab-mcp-server.
#
# Configuration is read from environment variables, or from a .env file in
# this directory if present (KEY=value lines). Required:
#   GITLAB_BASE_URL   e.g. https://gitlab.example.com
#   GITLAB_TOKEN      a GitLab Personal Access Token
# Optional:
#   TRANSPORT         'stdio' (default) or 'http'
#   PORT              port for http transport (default 3000)
#
# Usage:
#   ./run.sh

set -euo pipefail

# Resolve the directory this script lives in, so it works from anywhere.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Load .env if present (exports each KEY=value line, ignoring comments/blanks).
if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

# Validate required configuration.
missing=()
[[ -z "${GITLAB_BASE_URL:-}" ]] && missing+=("GITLAB_BASE_URL")
[[ -z "${GITLAB_TOKEN:-}" ]] && missing+=("GITLAB_TOKEN")
if (( ${#missing[@]} > 0 )); then
  echo "ERROR: missing required environment variable(s): ${missing[*]}" >&2
  echo "Set them in your shell or create a .env file (see .env.example)." >&2
  exit 1
fi

# Install dependencies on first run.
if [[ ! -d node_modules ]]; then
  echo "Installing dependencies..." >&2
  npm install
fi

# Build if the compiled output is missing or any source file is newer.
needs_build=0
if [[ ! -f dist/index.js ]]; then
  needs_build=1
elif [[ -n "$(find src -type f -newer dist/index.js 2>/dev/null)" ]]; then
  needs_build=1
fi
if (( needs_build )); then
  echo "Building..." >&2
  npm run build
fi

exec node dist/index.js
