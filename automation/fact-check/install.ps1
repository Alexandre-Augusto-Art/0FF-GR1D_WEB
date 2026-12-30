# Instala neste PC o servico que verifica o conteudo dos links do Fact Check (nao precisa de administrador).
#   - Copia o servico para %USERPROFILE%\.w4k3\fact\bin (independe do branch desta pasta)
#   - Cria a tarefa "0FF - Fact Check", que inicia sozinha ao entrar no Windows
# Precisa de: node 22, ffmpeg, Ollama com o modelo gemma4:26b-a4b-it-qat e o venv de automation\install-w4k3-task.ps1.
# Rode de novo sempre que automation/fact-check ou js/fact-check/{canal,text}.js mudarem.
# Pausar:  Stop-ScheduledTask -TaskName '0FF - Fact Check'   (a pagina avisa que o verificador esta fora do ar)
# Remover: Unregister-ScheduledTask -TaskName '0FF - Fact Check' -Confirm:$false
$ErrorActionPreference = 'Stop'
$nome = '0FF - Fact Check'
$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$bin = Join-Path $env:USERPROFILE '.w4k3\fact\bin'
$node = (Get-Command node.exe -ErrorAction Stop).Source
Get-Command ffmpeg.exe -ErrorAction Stop | Out-Null
if ([int]((& $node --version) -replace '^v(\d+).*', '$1') -lt 22) { throw 'Precisa do Node 22 ou mais novo' }
if (-not (Test-Path (Join-Path $env:USERPROFILE '.w4k3\reels\venv\Scripts\python.exe'))) { throw 'Falta o yt-dlp/Whisper: rode automation\install-w4k3-task.ps1' }

$servidor = Join-Path $bin 'automation\fact-check\servidor.js'
Stop-ScheduledTask -TaskName $nome -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($servidor) } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# mesma arvore de pastas do repositorio, so com o que o servico usa
foreach ($f in 'automation\fact-check\servidor.js', 'automation\fact-check\verificar.js', 'automation\fact-check\conteudo.js',
               'automation\reels\transcrever.py', 'js\fact-check\canal.js', 'js\fact-check\text.js',
               'vendor\noble-secp256k1\index.js', 'data\fact-worker.json', 'data\factchecks.json') {
  $destino = Join-Path $bin $f
  New-Item -ItemType Directory -Force -Path (Split-Path $destino) | Out-Null
  Copy-Item (Join-Path $raiz $f) $destino -Force
}

# a pagina cifra para a chave publicada: se for a de outro PC, nada funcionaria
$chave = & $node $servidor --chave
if ((Get-Content (Join-Path $bin 'data\fact-worker.json') -Raw | ConvertFrom-Json).chave -ne $chave) {
  throw "Ponha a chave deste PC em data/fact-worker.json, publique o site e rode de novo: $chave"
}

$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
# conhost --headless: o node roda sem abrir janela
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless `"$node`" `"$servidor`""
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
            -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $nome -Description 'Verifica o conteudo dos links enviados pela pagina Fact Check do site.' `
  -Action $action -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $user) -Settings $settings `
  -Principal (New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited) -Force | Out-Null
Start-ScheduledTask -TaskName $nome
Write-Host "ok: $nome (rodando; inicia sozinho ao entrar no Windows). Log: %USERPROFILE%\.w4k3\fact\servidor.log"
