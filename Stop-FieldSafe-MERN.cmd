@echo off
setlocal
cd /d "%~dp0"
if exist ".data\running" del ".data\running"
echo Requested a graceful stop of FieldSafe MERN.
