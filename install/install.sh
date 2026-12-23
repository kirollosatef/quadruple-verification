#!/usr/bin/env bash
# Quadruple Verification — macOS/Linux/WSL installer
# Usage: bash install/install.sh

set -euo pipefail

if ! command -v node &>/dev/null; then
    echo "ERROR: Node.js 18 or later is required: https://nodejs.org" >&2
    exit 1
fi

node "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/bin/cli.mjs"
