param([string]$UmiPath = '', [string]$OutputDir = 'release')
$ErrorActionPreference = 'Stop'
$projectDir = Split-Path $PSScriptRoot -Parent
Set-Location $projectDir
if (!$UmiPath) { $UmiPath = Join-Path $projectDir 'runtime\Umi-OCR' }
if (!(Test-Path (Join-Path $UmiPath 'Umi-OCR.exe'))) { throw '请通过 -UmiPath 指定完整 UmiOCR 稳定版目录' }
$portableDir = Join-Path $OutputDir 'SmartInvoiceWorkbench'
if (![IO.Path]::IsPathRooted($portableDir)) { $portableDir = Join-Path $projectDir $portableDir }
if (Test-Path -LiteralPath (Join-Path $portableDir 'data')) {
  throw '目标目录已有台账数据。请通过 -OutputDir 指定新的发布目录。'
}
Push-Location frontend
try {
  npm.cmd run build
  if ($LASTEXITCODE -ne 0) { throw '前端构建失败' }
} finally { Pop-Location }
& .venv\Scripts\python.exe -m PyInstaller --noconfirm --onedir --windowed --name SmartInvoiceWorkbench --icon 'frontend/public/workbench-logo.png' --distpath $OutputDir --workpath build --add-data 'frontend/dist;frontend/dist' --collect-all webview --collect-all pythonnet --hidden-import uvicorn.logging --hidden-import uvicorn.loops.auto --hidden-import uvicorn.protocols.http.auto --hidden-import uvicorn.protocols.websockets.auto --hidden-import uvicorn.lifespan.on --exclude-module numpy --exclude-module onnxruntime --exclude-module pymupdf4llm --exclude-module pymupdf_layout --exclude-module pytest launcher.py
if ($LASTEXITCODE -ne 0) { throw '桌面打包失败' }
$runtimeDir = Join-Path $portableDir 'runtime'
New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
if (!(Test-Path (Join-Path $projectDir 'runtime\unrar\UnRAR.exe'))) { throw 'Missing bundled UnRAR. Run scripts/prepare_assets.py first.' }
Copy-Item -LiteralPath (Join-Path $projectDir 'runtime\unrar') -Destination $runtimeDir -Recurse -Force
# Copy the engine and models without OCR logs or temporary documents.
$engineDir = Join-Path $runtimeDir 'Umi-OCR'
& robocopy $UmiPath $engineDir /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP /XD (Join-Path $UmiPath 'UmiOCR-data\logs') (Join-Path $UmiPath 'UmiOCR-data\temp_doc') | Out-Null
if ($LASTEXITCODE -gt 7) { throw 'UmiOCR runtime copy failed' }
Copy-Item -LiteralPath (Join-Path $projectDir 'README.md') -Destination (Join-Path $portableDir '使用说明.md') -Force
Copy-Item -LiteralPath (Join-Path $projectDir '电脑配置与Mac说明.md') -Destination $portableDir -Force
$licensePath = Join-Path $projectDir 'licenses\Umi-OCR-LICENSE.txt'
if (Test-Path $licensePath) { Copy-Item -LiteralPath $licensePath -Destination (Join-Path $runtimeDir 'Umi-OCR-LICENSE.txt') -Force }
& .venv\Scripts\python.exe scripts\prepare_umi.py (Join-Path $engineDir 'Umi-OCR.exe')
if ($LASTEXITCODE -ne 0) { throw 'UmiOCR portable configuration failed' }
& .venv\Scripts\python.exe scripts\collect_notices.py $portableDir
if ($LASTEXITCODE -ne 0) { throw 'Third-party notice collection failed' }
Write-Host "便携软件已生成：$portableDir\SmartInvoiceWorkbench.exe"
Write-Host '复制整个 SmartInvoiceWorkbench 文件夹到 Windows 10/11 64位电脑即可使用。'
