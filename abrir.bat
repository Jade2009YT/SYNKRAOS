@echo off
REM ===========================================================================
REM  SynkraOS - arranque en Windows
REM
REM  Levanta un servidor local y abre la aplicacion en el navegador.
REM
REM  Se sirve por http://localhost en lugar de abrir el archivo directamente
REM  porque el navegador solo considera "contexto seguro" a localhost y a
REM  https. Sin eso no funcionan ni el cifrado de contrasenas ni la
REM  instalacion como aplicacion.
REM
REM  Uso: doble clic en este archivo.
REM ===========================================================================

setlocal
set PUERTO=8080
cd /d "%~dp0"

echo.
echo   SynkraOS
echo   ========
echo.

REM Se busca un servidor disponible, por orden de preferencia.
where py >nul 2>&1
if %errorlevel%==0 (
  set SERVIDOR=py -m http.server %PUERTO%
  goto :arrancar
)

where python >nul 2>&1
if %errorlevel%==0 (
  set SERVIDOR=python -m http.server %PUERTO%
  goto :arrancar
)

where node >nul 2>&1
if %errorlevel%==0 (
  set SERVIDOR=npx --yes serve -l %PUERTO% .
  goto :arrancar
)

echo   No se ha encontrado ni Python ni Node en este equipo.
echo.
echo   Tienes dos opciones:
echo.
echo     1^) Instalar Python desde https://python.org
echo        ^(marca "Add Python to PATH" durante la instalacion^)
echo.
echo     2^) Abrir directamente el archivo dist\synkraos.html
echo        Funciona, pero sin cifrado fuerte de contrasenas.
echo.
pause
exit /b 1

:arrancar
echo   Servidor: http://localhost:%PUERTO%
echo.
echo   Deja esta ventana abierta mientras uses la aplicacion.
echo   Para cerrar el servidor: pulsa Ctrl+C o cierra esta ventana.
echo.

REM Se espera un momento antes de abrir el navegador para que el servidor
REM haya arrancado y no muestre un error de conexion.
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:%PUERTO%"

%SERVIDOR%
