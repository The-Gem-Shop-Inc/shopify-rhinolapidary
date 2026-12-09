param(
  [Parameter(Mandatory)] [string]$ProofPackage,
  [Parameter(Mandatory)] [Guid]$ExpectedInactiveDeployment,
  [Parameter(Mandatory)] [switch]$ConfirmInactiveProof
)

$ErrorActionPreference = 'Stop'
if (-not $ConfirmInactiveProof) { throw 'Confirm the approved Worker has no schedule and dispatch is suspended.' }
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$wrangler = Join-Path $root 'node_modules/wrangler/bin/wrangler.js'
$config = Join-Path $root 'server/epic-l-policy2-staff/wrangler.b10d.jsonc'
$packagePath = (Resolve-Path -LiteralPath $ProofPackage).Path
$manifest = Get-Content -LiteralPath (Join-Path $packagePath 'manifest.json') -Raw | ConvertFrom-Json
$routingPath = Join-Path $packagePath 'routing.json'
$routing = Get-Content -LiteralPath $routingPath -Raw
$route = $routing | ConvertFrom-Json
if ($route.mode -cne 'HOSTED_SYNTHETIC' -or $route.channelId -cne '1506684202706403510' -or
    (Get-FileHash -LiteralPath $routingPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.routingDigest -or
    $route.revision -cne $manifest.routingRevision -or [datetimeoffset]$manifest.proofExpiresAt -le [datetimeoffset]::UtcNow) {
  throw 'Proof routing metadata or expiry is invalid.'
}
$deployment = (& node $wrangler deployments status --config $config --json | ConvertFrom-Json)
if ($LASTEXITCODE -ne 0 -or $deployment.id -ne $ExpectedInactiveDeployment.ToString()) {
  throw 'The exact inactive Worker deployment could not be verified.'
}
$names = @('RHINO_DISCORD_WEBHOOK_URL','RESEND_API_KEY','RESEND_WEBHOOK_SECRET','RESEND_CORRELATION_KEY','NOTIFICATION_ROUTING_CONFIG')
$existing = & node $wrangler secret list --config $config --format json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or @($existing | Where-Object { $_.name -in $names }).Count) {
  throw 'Existing proof credentials require reconciliation before any update.'
}

function Read-PrivateValue([string]$label) {
  $secure = Read-Host $label -AsSecureString
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $secure.Dispose()
  }
}

$secrets = @{}
try {
  $secrets.RHINO_DISCORD_WEBHOOK_URL = Read-PrivateValue 'Current replacement HRDE webhook URL (hidden)'
  $secrets.RESEND_API_KEY = Read-PrivateValue 'Dedicated Resend sending-only API key (hidden)'
  $secrets.RESEND_WEBHOOK_SECRET = Read-PrivateValue 'Resend signing secret for the dedicated proof callback (hidden)'
  if ($secrets.RHINO_DISCORD_WEBHOOK_URL -cnotmatch '^https://discord\.com/api/(?:v10/)?webhooks/([1-9][0-9]{16,19})/[A-Za-z0-9_-]{32,128}$' -or
      $Matches[1] -cne $route.webhookId -or $secrets.RESEND_API_KEY -cnotmatch '^re_[A-Za-z0-9_-]+$' -or
      $secrets.RESEND_WEBHOOK_SECRET -cnotmatch '^whsec_[A-Za-z0-9+/=_-]+$') { throw 'A credential has an unexpected format or webhook identity.' }
  $secrets.RESEND_CORRELATION_KEY = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
  $secrets.NOTIFICATION_ROUTING_CONFIG = $routing
  $start = [Diagnostics.ProcessStartInfo]::new((Get-Command node -CommandType Application | Select-Object -First 1).Source)
  $start.WorkingDirectory = $root
  $start.UseShellExecute = $false
  $start.RedirectStandardInput = $true
  foreach ($arg in @($wrangler,'secret','bulk','--config',$config)) { $start.ArgumentList.Add($arg) }
  foreach ($name in @('NODE_DEBUG','NODE_DEBUG_NATIVE','NODE_OPTIONS','WRANGLER_LOG_PATH')) { [void]$start.Environment.Remove($name) }
  $start.Environment['WRANGLER_LOG'] = 'error'
  $process = [Diagnostics.Process]::Start($start)
  try {
    $process.StandardInput.WriteLine(($secrets | ConvertTo-Json -Compress))
    $process.StandardInput.Close()
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) { throw 'Credential upload stopped. Inspect the deployment and listed binding names before retrying.' }
  } finally { $process.Dispose() }
  Write-Output 'Proof credential upload completed. Verify binding names and inactive deployment before continuing.'
} finally { $secrets.Clear() }
