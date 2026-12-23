# Quadruple Verification — Windows PowerShell installer
# Usage: .\install\install.ps1

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "ERROR: Node.js 18 or later is required: https://nodejs.org" -ForegroundColor Red
    exit 1
}

node (Join-Path (Split-Path -Parent $PSScriptRoot) "bin/cli.mjs")
exit $LASTEXITCODE
