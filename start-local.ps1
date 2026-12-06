# Start SecureVault locally. Loads .env without printing secrets.
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $repoRoot

$envFile = Join-Path $repoRoot '.env'
if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith('#') -and $line.Contains('=')) {
            $parts = $line -split '=', 2
            $name = $parts[0].Trim()
            $value = $parts[1].Trim().Trim('"').Trim("'")
            if ($name -match '^[A-Za-z_][A-Za-z0-9_]*$' -and $value) {
                [Environment]::SetEnvironmentVariable($name, $value, 'Process')
            }
        }
    }
}

if (-not $env:TOKEN_SECRET) {
    $env:TOKEN_SECRET = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
}
if (-not $env:DB_HOST -and -not $env:DB_JDBC_URL -and -not $env:CLOUD_SQL_INSTANCE) {
    $env:DB_HOST = '127.0.0.1'
}
if (-not $env:DB_PORT) { $env:DB_PORT = '3306' }
if (-not $env:DB_NAME) { $env:DB_NAME = 'password_manager' }
if (-not $env:SERVER_PORT -and -not $env:PORT) { $env:SERVER_PORT = '8080' }

# Clean inconsistent outputs, but keep Gradle running in the foreground while bootRun is active.
& .\gradlew.bat clean bootRun
