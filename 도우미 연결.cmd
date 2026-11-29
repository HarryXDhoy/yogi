@echo off
setlocal DisableDelayedExpansion
set "PYTHON_MANAGER_AUTOMATIC_INSTALL=false"
set "PYLAUNCHER_ALLOW_INSTALL="
py -3 -c "import sys; sys.exit(sys.version_info < (3, 11))" >nul 2>nul
if not errorlevel 1 goto launcher
python -c "import sys; sys.exit(sys.version_info < (3, 11))" >nul 2>nul
if not errorlevel 1 goto interpreter
echo Install Python 3.11 or later from python.org, including venv and ensurepip.
pause
exit /b 1
:launcher
py -3 -B "%~dp0helper\install.py"
goto done
:interpreter
python -B "%~dp0helper\install.py"
:done
set "result=%ERRORLEVEL%"
pause
exit /b %result%
