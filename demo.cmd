@echo off
setlocal
cd /d "%~dp0"
rem Use a normal Node.js installation first, then the packaged Codex runtime.
powershell.exe -NoProfile -Command ^
  "$nodes = @(Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source); $nodes += @(Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime.*' -ErrorAction SilentlyContinue | Where-Object { $_.PublisherId -eq '3k8sg7r9htsxt' } | Sort-Object Version -Descending | ForEach-Object { Join-Path $_.InstallLocation 'dependencies\node\bin\node.exe' }); foreach ($node in $nodes) { if (Test-Path -LiteralPath $node) { $version = & $node --version; if ($version -match '^v(\d+)' -and [int]$Matches[1] -ge 20) { & $node scripts/preview.mjs --demo; exit $LASTEXITCODE } } }; Write-Error 'Node.js 20+ is required. https://nodejs.org/'; exit 1"
exit /b %errorlevel%
