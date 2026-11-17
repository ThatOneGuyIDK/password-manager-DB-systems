@echo off
rem ============================================================
rem  SecureVault UI Preview - one-click launcher
rem  Starts a tiny local web server and opens the gallery.
rem  A server (instead of double-clicking index.html) is required
rem  for WebCrypto + clipboard support, so passwords can actually
rem  be decrypted and revealed in the preview.
rem
rem  Node is preferred: server.js sends Cache-Control: no-store, so the
rem  browser always shows the current UI after a refresh.ps1 re-sync.
rem ============================================================
setlocal
cd /d "%~dp0"
set "PORT=8137"
set "URL=http://localhost:%PORT%/index.html"

where node >nul 2>&1
if not errorlevel 1 (
    echo Starting SecureVault UI preview ^(Node^) at %URL% ...
    start "" "%URL%"
    node server.js
    goto :done
)

where python >nul 2>&1
if not errorlevel 1 (
    echo Starting SecureVault UI preview ^(Python^) at %URL% ...
    echo NOTE: Python sends no no-cache headers - if pages look stale
    echo after preview\refresh.ps1, press Ctrl+F5 in the browser.
    start "" "%URL%"
    python -m http.server %PORT%
    goto :done
)

where py >nul 2>&1
if not errorlevel 1 (
    echo Starting SecureVault UI preview ^(Python^) at %URL% ...
    start "" "%URL%"
    py -m http.server %PORT%
    goto :done
)

where php >nul 2>&1
if not errorlevel 1 (
    echo Starting SecureVault UI preview ^(PHP^) at %URL% ...
    start "" "%URL%"
    php -S localhost:%PORT%
    goto :done
)

echo No Node.js, Python or PHP found on this machine.
echo You can still double-click preview\index.html for a limited preview
echo (passwords will display as dots instead of being decrypted).
pause

:done
endlocal
