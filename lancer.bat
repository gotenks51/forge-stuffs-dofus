@echo off
cd /d "%~dp0"
where python >nul 2>nul || (echo Python n est pas installe. Installe-le depuis https://www.python.org/downloads/ en cochant "Add python.exe to PATH", puis relance. & pause & exit /b)
python -c "import ortools" 2>nul || python -m pip install -r requirements.txt
python server.py
pause
