@echo off
rem Fantasy RPG - launch the engine (server + browser) on Windows.
rem Usage: launch.bat [port]  (default 8090)
setlocal EnableExtensions
set HERE=%~dp0
set PORT=%1
if "%PORT%"=="" set PORT=8090

rem Kill any previous server on this port
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":%PORT% " ^| findstr "LISTENING"') do (
  taskkill /PID %%p /F >nul 2>&1
)

rem Start the server detached so it survives this script exiting
start "" /b python "%HERE%server.py" --port %PORT%

set URL=http://127.0.0.1:%PORT%/
echo [engine] started in background
echo [engine] URL %URL%

rem Open the browser
start "" "%URL%"
