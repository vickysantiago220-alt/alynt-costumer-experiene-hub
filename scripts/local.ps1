param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('check-connection', 'dev', 'migrate')]
  [string]$Action
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot

$securePassword = $null
$passwordPointer = [IntPtr]::Zero
$passwordText = $null
$priorDatabaseUrl = [Environment]::GetEnvironmentVariable('DATABASE_URL', 'Process')
$priorPgPassword = [Environment]::GetEnvironmentVariable('PGPASSWORD', 'Process')

try {
  $securePassword = Read-Host -Prompt 'Senha PostgreSQL de postgres (entrada oculta)' -AsSecureString
  if (-not $securePassword -or $securePassword.Length -eq 0) { throw 'A senha não pode ser vazia.' }

  $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
  $passwordText = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)

  if ($Action -eq 'check-connection' -or $Action -eq 'migrate') {
    $env:PGPASSWORD = $passwordText
    $psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
    if (-not (Test-Path -LiteralPath $psql -PathType Leaf)) { throw 'psql.exe não foi encontrado no diretório PostgreSQL 18 esperado.' }
    $identity = & $psql -X -w -h localhost -p 5432 -U postgres -d customer_experience_hub -A -t -F '|' -v ON_ERROR_STOP=1 -c "SELECT current_database(), current_user, pg_encoding_to_char(encoding), pg_get_userbyid(datdba) FROM pg_database WHERE datname = current_database();" 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'A verificação de conexão falhou. Confira a senha e a disponibilidade do banco.' }
    if (([string]$identity).Trim() -ne 'customer_experience_hub|postgres|UTF8|postgres') { throw 'A conexão não corresponde ao banco, usuário, encoding e proprietário esperados.' }
    if ($Action -eq 'migrate') {
      $hasMigrationHistory = & $psql -X -w -h localhost -p 5432 -U postgres -d customer_experience_hub -A -t -v ON_ERROR_STOP=1 -c "SELECT to_regclass('public._prisma_migrations') IS NOT NULL;" 2>$null
      if ($LASTEXITCODE -ne 0 -or ([string]$hasMigrationHistory).Trim() -eq 't') { throw 'Já existe histórico Prisma; migration inicial cancelada sem alterações.' }
      $tableCount = & $psql -X -w -h localhost -p 5432 -U postgres -d customer_experience_hub -A -t -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public';" 2>$null
      if ($LASTEXITCODE -ne 0 -or [int]([string]$tableCount).Trim() -ne 0) { throw 'O schema public não está vazio; migration cancelada sem alterações.' }
      $env:DATABASE_URL = "postgresql://postgres:$([Uri]::EscapeDataString($passwordText))@localhost:5432/customer_experience_hub?schema=public"
      npx prisma migrate deploy
      if ($LASTEXITCODE -ne 0) { throw 'Prisma migrate deploy falhou.' }
      & $psql -X -w -h localhost -p 5432 -U postgres -d customer_experience_hub -A -t -v ON_ERROR_STOP=1 -c "SELECT schemaname || '.' || tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;" 2>$null
      if ($LASTEXITCODE -ne 0) { throw 'Migration foi executada, mas a consulta de confirmação falhou.' }
    }
  }
  elseif ($Action -eq 'dev') {
    $encodedPassword = [Uri]::EscapeDataString($passwordText)
    $env:DATABASE_URL = "postgresql://postgres:$encodedPassword@localhost:5432/customer_experience_hub?schema=public"
    npm run dev
    if ($LASTEXITCODE -ne 0) { throw 'O servidor de desenvolvimento encerrou com erro.' }
  }
}
catch {
  Write-Error $_.Exception.Message
  exit 1
}
finally {
  if ($passwordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
  if ($securePassword) { $securePassword.Dispose() }
  $passwordText = $null
  if ($null -eq $priorPgPassword) { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue } else { $env:PGPASSWORD = $priorPgPassword }
  if ($null -eq $priorDatabaseUrl) { Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue } else { $env:DATABASE_URL = $priorDatabaseUrl }
}
