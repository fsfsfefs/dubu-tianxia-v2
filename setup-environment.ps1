$ErrorActionPreference = 'Stop'
$project = 'D:\dubutianxian完善'
Set-Location -LiteralPath $project
$runtime = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies'
$python = Join-Path $runtime 'python\python.exe'
if (!(Test-Path -LiteralPath $python)) { throw 'Python 3.12 runtime not found.' }
$venv = Join-Path $project 'apps\api\.venv'
$cfg = Join-Path $venv 'pyvenv.cfg'
New-Item -ItemType Directory -Force -Path '.tmp\environment-setup' | Out-Null
if (Test-Path -LiteralPath $cfg) {
  Copy-Item -LiteralPath $cfg -Destination ('.tmp\environment-setup\pyvenv-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.cfg')
}
& $python -m venv --upgrade $venv
if ($LASTEXITCODE -ne 0) { throw 'Virtual environment repair failed.' }
$venvPython = Join-Path $venv 'Scripts\python.exe'
& $venvPython -m ensurepip --upgrade
if ($LASTEXITCODE -ne 0) { throw 'pip setup failed.' }
& $venvPython -m pip install -r apps\api\requirements-win-py312.lock
if ($LASTEXITCODE -ne 0) { throw 'API dependency installation failed.' }
& $venvPython -m pip install --no-deps --no-build-isolation -e 'apps/api[test]'
if ($LASTEXITCODE -ne 0) { throw 'API registration failed.' }
& $venvPython -m pip check
if ($LASTEXITCODE -ne 0) { throw 'Python dependency check failed.' }
$node = Join-Path $runtime 'node\bin\node.exe'
if (!(Test-Path -LiteralPath $node)) { throw 'Node runtime not found.' }
$env:PATH = (Split-Path $node) + ';' + $env:PATH
$npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
if ($npmCommand) {
  $npm = $npmCommand.Source
} else {
  # Keep npm local to this project; do not change the global environment.
  $npmRoot = Join-Path $project '.tmp\environment-setup\npm'
  New-Item -ItemType Directory -Force -Path $npmRoot | Out-Null
  $npmArchive = Join-Path $npmRoot 'npm.tgz'
  Invoke-WebRequest -Uri 'https://registry.npmjs.org/npm/-/npm-11.6.2.tgz' -OutFile $npmArchive
  tar.exe -xzf $npmArchive -C $npmRoot
  if ($LASTEXITCODE -ne 0) { throw 'npm extraction failed.' }
  $npm = Join-Path $npmRoot 'package\bin\npm-cli.js'
}
Push-Location apps\web
try {
  if ($npm.EndsWith('.js')) { & $node $npm ci } else { & $npm ci }
  if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency installation failed.' }
  if ($npm.EndsWith('.js')) { & $node $npm run build } else { & $npm run build }
  if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
} finally { Pop-Location }
& $venvPython -c "import fastapi, uvicorn, httpx, keyring, fastembed, pypdf; from reader_next_api.main import app; print('Backend imports OK')"
if ($LASTEXITCODE -ne 0) { throw 'Backend import check failed.' }
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\restart-dev.ps1 -ValidateOnly
if ($LASTEXITCODE -ne 0) { throw 'Startup validation failed.' }
Write-Host 'Environment ready. Double-click restart-dev.cmd to start.' -ForegroundColor Green
Read-Host 'Press Enter to close'
