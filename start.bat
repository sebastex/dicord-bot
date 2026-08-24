@echo off
setlocal

rem ---------------------------------------------------------------------------
rem One-click start for Windows: installs dependencies on first run, starts the
rem bundled Postgres if Docker is available, applies migrations, builds the
rem dashboard for production, then runs the dashboard + bot together.
rem
rem Double-click this file, or run it from a terminal with: start.bat
rem The window stays open showing both apps' logs; closing it stops both.
rem ---------------------------------------------------------------------------

cd /d "%~dp0"

echo.
echo === Discord Community Platform - start.bat ===
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo [FAIL] Node.js was not found on PATH.
    echo        Install Node 20.12+ from https://nodejs.org, then run this file again.
    pause
    exit /b 1
)

where pnpm >nul 2>&1
if errorlevel 1 (
    echo pnpm was not found - enabling it via corepack...
    call corepack enable
    call corepack prepare pnpm@11.23.0 --activate
    where pnpm >nul 2>&1
    if errorlevel 1 (
        echo [FAIL] Could not set up pnpm. Install it manually: npm install -g pnpm
        pause
        exit /b 1
    )
)

if not exist ".env" (
    echo [FAIL] No .env file found.
    echo        Copying .env.example to .env for you now.
    copy .env.example .env >nul
    echo        Open .env and fill in DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET,
    echo        DISCORD_BOT_TOKEN, and DISCORD_PUBLIC_KEY from
    echo        https://discord.com/developers/applications, then run this file again.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo Installing dependencies - first run only, this can take a minute...
    call pnpm install
    if errorlevel 1 (
        echo [FAIL] pnpm install failed. See the output above.
        pause
        exit /b 1
    )
)

where docker >nul 2>&1
if errorlevel 1 (
    echo Docker was not found - skipping automatic database startup.
    echo Make sure Postgres is running and DATABASE_URL in .env points to it.
) else (
    echo Starting Postgres via Docker...
    call pnpm db:up
)

echo.
echo Applying database migrations...
call pnpm db:migrate
if errorlevel 1 (
    echo [FAIL] Migration failed - is Postgres running and reachable at the
    echo        DATABASE_URL in .env?
    pause
    exit /b 1
)

echo.
echo Building the dashboard for production...
call pnpm build
if errorlevel 1 (
    echo [FAIL] Build failed. See the output above.
    pause
    exit /b 1
)

echo.
echo Starting the dashboard and bot. Leave this window open.
echo Dashboard: http://localhost:3000
echo Press Ctrl+C, or close this window, to stop both.
echo.
call pnpm start

pause
