@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    echo Please install the environment using the commands in README.md.
    pause
    exit /b 1
)
".venv\Scripts\python.exe" -X utf8 demo_server.py --open
if "%errorlevel%"=="2" (
    pause
    exit /b 0
)
if errorlevel 1 pause
