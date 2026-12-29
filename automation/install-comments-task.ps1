<#
  Instala o carteiro dos comentários neste PC (não precisa de administrador).

  - Copia run-comments.ps1 para %USERPROFILE%\.w4k3\bin (cópia estável, independente do branch desta pasta).
  - Cria a tarefa "0FF - Comentarios" no Agendador de Tarefas: a cada 15 minutos, sem abrir janela,
    busca os comentários novos nos relays do Nostr e publica em data/comments.json.
  Rode de novo sempre que mudar o run-comments.ps1.

    powershell -ExecutionPolicy Bypass -File automation\install-comments-task.ps1

  Para testar sem publicar:
    powershell -ExecutionPolicy Bypass -File $env:USERPROFILE\.w4k3\bin\run-comments.ps1 -DryRun
  Para remover:
    Unregister-ScheduledTask -TaskName '0FF - Comentarios' -Confirm:$false
#>
$ErrorActionPreference = 'Stop'
foreach ($cmd in 'git.exe', 'node.exe') {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "$cmd não está no PATH" }
}
$bin = Join-Path $env:USERPROFILE '.w4k3\bin'
New-Item -ItemType Directory -Force -Path $bin | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'run-comments.ps1') $bin -Force
$script = Join-Path $bin 'run-comments.ps1'

$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
# conhost --headless: roda o PowerShell sem piscar janela a cada 15 minutos (Windows 11)
$action = New-ScheduledTaskAction -Execute 'conhost.exe' `
  -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$script`""
$every = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)
$logon = New-ScheduledTaskTrigger -AtLogOn -User $user
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName '0FF - Comentarios' -Action $action -Trigger $every, $logon -Settings $settings `
  -Principal $principal -Force `
  -Description 'Carteiro dos comentários do site: relays Nostr -> data/comments.json, a cada 15 min. Log em %USERPROFILE%\.w4k3\logs.' | Out-Null
Write-Host 'ok: 0FF - Comentarios (a cada 15 min e ao entrar no Windows)'
