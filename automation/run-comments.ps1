<#
  Carteiro dos comentários (PC de casa): busca os comentários novos nos relays do Nostr e publica
  em data/comments.json no GitHub. Instalado por automation\install-comments-task.ps1 (a cada 15 min).

  Roda num clone dedicado (%USERPROFILE%\.w4k3\comments-clone, igual ao origin/main), para não
  mexer na sua cópia de trabalho nem no clone do W4K3. Sem comentário novo, não faz nada.
  Log (só quando há novidade ou erro): %USERPROFILE%\.w4k3\logs\comentarios-AAAA-MM.log

    run-comments.ps1            busca, grava e publica
    run-comments.ps1 -DryRun    só mostra o que gravaria
#>
param([switch]$DryRun)

$ErrorActionPreference = 'Stop'
$RepoUrl = 'https://github.com/Alexandre-Augusto-Art/0FF-GR1D_WEB.git'
$Base  = Join-Path $env:USERPROFILE '.w4k3'
$Clone = Join-Path $Base 'comments-clone'
$LogDir = Join-Path $Base 'logs'
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$log = Join-Path $LogDir ("comentarios-{0:yyyy-MM}.log" -f (Get-Date))
$out = New-Object System.Collections.Generic.List[string]
function Say([string]$t) { $out.Add("[{0:yyyy-MM-dd HH:mm}] $t" -f (Get-Date)); Write-Host $t }

$mutex = New-Object System.Threading.Mutex($false, 'Local\0FF-Comentarios')
if (-not $mutex.WaitOne(0)) { exit 0 }  # a execução anterior ainda não terminou

function Invoke-Native([string]$what, [scriptblock]$cmd) {
  # git escreve progresso no stderr; no PowerShell 5.1 isso não pode virar erro fatal
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { $lines = & $cmd 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $prev }
  if ($LASTEXITCODE -ne 0) { throw "$what falhou (código $LASTEXITCODE): $($lines -join ' | ')" }
  return $lines
}

$failed = $false
try {
  if (-not (Test-Path (Join-Path $Clone '.git'))) { Invoke-Native 'git clone' { git clone --quiet $RepoUrl $Clone } | Out-Null }
  Invoke-Native 'git fetch' { git -C $Clone fetch --quiet origin main } | Out-Null
  Invoke-Native 'git reset' { git -C $Clone checkout --quiet -B main origin/main --force } | Out-Null

  $sync = Join-Path $Clone 'automation\comments\sync.js'
  if (-not (Test-Path $sync)) { throw 'automation/comments/sync.js ainda não está no GitHub (faça o push primeiro)' }
  $extra = @(); if ($DryRun) { $extra = @('--dry-run') }
  $lines = Invoke-Native 'sync.js' { node $sync --root $Clone @extra }
  $novos = [int](($lines | Where-Object { $_ -match '^NOVOS\|' } | Select-Object -Last 1) -replace '^NOVOS\|', '')
  if ($novos -eq 0 -or $DryRun) { $lines | Write-Host; exit 0 }
  $lines | Where-Object { $_ -notmatch '^NOVOS\|' } | ForEach-Object { Say $_ }

  Invoke-Native 'validate.js' { node (Join-Path $Clone 'automation\validate.js') } | Out-Null
  Invoke-Native 'git add' { git -C $Clone add data/comments.json } | Out-Null
  $msg = if ($novos -eq 1) { 'Comentários: 1 novo' } else { "Comentários: $novos novos" }
  Invoke-Native 'git commit' { git -C $Clone commit --quiet -m $msg } | Out-Null
  # a Action de reserva e os scripts do W4K3 também publicam no main: tenta de novo se alguém empurrou antes
  $pushed = $false
  for ($i = 0; $i -lt 3 -and -not $pushed; $i++) {
    try {
      Invoke-Native 'git pull' { git -C $Clone pull --quiet --rebase origin main } | Out-Null
      Invoke-Native 'git push' { git -C $Clone push --quiet origin HEAD:main } | Out-Null
      $pushed = $true
    } catch { Start-Sleep -Seconds 10 }
  }
  if (-not $pushed) { throw 'git push falhou 3 vezes' }
  Say "publicado: $msg"
} catch {
  $failed = $true
  Say "ERRO: $_"
} finally {
  if ($out.Count) { Add-Content -Path $log -Value $out -Encoding UTF8 }
  $mutex.ReleaseMutex()
}
if ($failed) { exit 1 }
