@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist ".venv\Scripts\pythonw.exe" (
  start "" ".venv\Scripts\pythonw.exe" "launcher.py"
  exit /b
)
if exist "release\windows-portable-fix\SmartInvoiceWorkbench\SmartInvoiceWorkbench.exe" (
  start "" "release\windows-portable-fix\SmartInvoiceWorkbench\SmartInvoiceWorkbench.exe"
  exit /b
)
if exist "release\SmartInvoiceWorkbench\SmartInvoiceWorkbench.exe" (
  start "" "release\SmartInvoiceWorkbench\SmartInvoiceWorkbench.exe"
  exit /b
)
if not exist ".venv\Scripts\pythonw.exe" (
  echo 请先运行 scripts\setup.ps1，或使用 release 中的便携版本。
  pause
  exit /b 1
)
start "" ".venv\Scripts\pythonw.exe" "launcher.py"
