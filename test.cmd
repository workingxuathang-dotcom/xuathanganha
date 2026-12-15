@echo off
rem All tests: browser tests (Node + headless Chrome, fake db, no network) then the Python importer tests.
rem Exit code is non-zero if either fails. VERBOSE=1 lists every check, SHOTS=1 saves screenshots to %TEMP%\kho-shots.
setlocal
node "%~dp0tests\run.mjs"
set NODE_RC=%ERRORLEVEL%
python -m pytest "%~dp0import" -q
set PY_RC=%ERRORLEVEL%
if not "%NODE_RC%"=="0" exit /b 1
if not "%PY_RC%"=="0" exit /b 1
exit /b 0
