@echo off
rem RATHA: double-click to start everything (backend, status page, Unity app). First run installs and builds what is missing.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
if errorlevel 1 pause
