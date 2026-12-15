@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\Build-Apps.ps1" %*
exit /b %ERRORLEVEL%
