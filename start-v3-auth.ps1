param([ValidateSet(8085, 8086)][int]$WebPort = 8085)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if ((git branch --show-current) -ne 'integration/firebase-v3') {
  throw 'Switch to integration/firebase-v3 before running V3 startup.'
}
if ($env:FIREBASE_AUTH_EMULATOR_HOST) {
  throw 'Use a clean shell without FIREBASE_AUTH_EMULATOR_HOST.'
}
if (!$env:GOOGLE_APPLICATION_CREDENTIALS) {
  $env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\MOTOROLA\secrets\firebase-service-account.json'
}
$key = (Resolve-Path -LiteralPath $env:GOOGLE_APPLICATION_CREDENTIALS).Path
if ($key.StartsWith("$PSScriptRoot\", [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Keep Firebase Admin credentials outside this repository.'
}
if (!$env:JWT_SECRET) {
  $env:JWT_SECRET = node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"
}
if ($env:JWT_SECRET.Length -lt 32) {
  throw 'Supply a strong JWT_SECRET of at least 32 characters.'
}
foreach ($port in 3000, $WebPort) {
  if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains $port) {
    throw "Port $port is occupied. Stop the previous server or choose another port."
  }
}

$flutter = if (Test-Path C:\src\flutter\bin\flutter.bat) { 'C:\src\flutter\bin\flutter.bat' } else { (Get-Command flutter.bat).Source }
$env:PORT = '3000'
if (!$env:SQLITE_DB_PATH) {
  $env:SQLITE_DB_PATH = Join-Path $PSScriptRoot 'backend\saark_bms.sqlite'
}

Push-Location backend
try {
  node -e "const a=require('firebase-admin/app');a.initializeApp({credential:a.applicationDefault(),projectId:'saark-bms'});require('firebase-admin/auth').getAuth().listUsers(1).then(()=>process.exit(0)).catch(()=>process.exit(1))"
  if ($LASTEXITCODE) {
    throw 'Firebase Admin check failed. Check saark-bms credentials, permissions, and connectivity.'
  }
  npm.cmd run build
  if ($LASTEXITCODE) { throw 'NestJS compilation failed.' }
  npm.cmd run migration:foundation
  if ($LASTEXITCODE) { throw 'V3 SQLite migrations failed.' }
  $server = Start-Process node.exe -ArgumentList 'dist/main.js' -PassThru -NoNewWindow
} finally {
  Pop-Location
}

try {
  for ($i = 0; $i -lt 40; $i++) {
    if ($server.HasExited) { throw 'NestJS exited during startup.' }
    try {
      $spec = Invoke-RestMethod http://127.0.0.1:3000/api/docs-json -TimeoutSec 2
      if ($spec.paths.'/auth/firebase-login'.post) { break }
    } catch {}
    Start-Sleep -Milliseconds 500
  }
  if ($i -eq 40) { throw 'Backend failed readiness check on port 3000.' }
  Set-Location frontend
  & $flutter run -d chrome --web-hostname localhost --web-port=$WebPort --dart-define=API_BASE_URL=http://127.0.0.1:3000
  if ($LASTEXITCODE) { throw 'Flutter exited with an error.' }
} finally {
  if ($server -and !$server.HasExited) { $server.Kill() }
  Set-Location $PSScriptRoot
}
