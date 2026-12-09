$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$wrangler = Join-Path $root 'node_modules/wrangler/bin/wrangler.js'
$config = Join-Path $root 'server/epic-l-policy2-staff/wrangler.b10d.jsonc'
$proof = Get-Content -LiteralPath (Join-Path $root 'docs/qa/evidence/epic-l/b10e-hosted-notification-provisioning.json') -Raw | ConvertFrom-Json
$channel = '1506684202706403510'
$trackedConfig = Get-Content -LiteralPath $config -Raw | ConvertFrom-Json
if ($trackedConfig.name -cne 'rhino-policy2-notifications' -or $trackedConfig.account_id -cne '5730081da21c60a5171a41dc792371cd' -or
    $proof.worker -cne $trackedConfig.name -or $proof.accountId -cne $trackedConfig.account_id -or
    $proof.origin -cne $trackedConfig.vars.NOTIFICATION_ORIGIN -or $proof.dispatchEnabled -ne $false -or @($proof.schedules).Count) {
  throw 'The tracked B10E provisioning record does not match the callback-only proof.'
}
$deployment = (& node $wrangler deployments status --config $config --json | ConvertFrom-Json)
if ($LASTEXITCODE -ne 0 -or $deployment.id -cne $proof.callbackDeployment -or @($deployment.versions).Count -ne 1 -or
    $deployment.versions[0].version_id -cne $proof.callbackVersion -or $deployment.versions[0].percentage -ne 100) {
  throw 'The exact callback-only deployment could not be verified.'
}
$db = (& node $wrangler d1 info $proof.databaseName --config $config --json | ConvertFrom-Json)
if ($LASTEXITCODE -ne 0 -or $db.uuid -cne $proof.databaseId -or $db.name -cne 'rhino-policy2-notifications-proof-d1') {
  throw 'The exact B10E proof database could not be verified.'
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

function Confirm-Choice([string]$label) { (Read-Host "$label [yes/no]").Trim().ToLowerInvariant() -eq 'yes' }

$secrets = @{}
try {
  $guild = (Read-Host 'Discord server ID').Trim()
  $roles = [ordered]@{ inspector = 'Rhino Inspector'; service = 'Rhino Service Representative'; delegator = 'Rhino Delegator' }
  $roleIds = @{}
  $mentionable = @{}
  foreach ($name in $roles.Keys) {
    $roleIds[$name] = (Read-Host "$($roles[$name]) role ID").Trim()
    $mentionable[$name] = Confirm-Choice "Can HRDE mention $($roles[$name]) in the restricted channel?"
  }
  if (-not (Confirm-Choice "Is HRDE channel $channel restricted to the approved staff audience?") -or -not $mentionable.inspector) {
    throw 'The restricted channel and Rhino Inspector mentionability must be confirmed.'
  }
  Write-Output 'Assignment audiences proposed for verification: Kevin → Inspector, Avery and Warehouse employee → Service Representative, Veronica, Stephanie and Sarah → Delegator.'
  $assignments = [ordered]@{ kevin = 'inspector'; avery = 'service'; warehouse_employee = 'service'; veronica = 'delegator'; stephanie = 'delegator'; sarah = 'delegator' }
  if (-not (Confirm-Choice 'Approve the proposed assignment audiences?')) {
    foreach ($employee in @($assignments.Keys)) {
      $audience = (Read-Host "Audience for $employee (inspector, service, delegator)").Trim().ToLowerInvariant()
      $assignments[$employee] = $audience
    }
  }
  $secrets.RHINO_DISCORD_WEBHOOK_URL = Read-PrivateValue 'Current replacement HRDE webhook URL (hidden)'
  $secrets.RESEND_API_KEY = Read-PrivateValue 'Dedicated Resend sending-only API key (hidden)'
  $secrets.RESEND_WEBHOOK_SECRET = Read-PrivateValue 'Resend signing secret for the dedicated proof callback (hidden)'
  $id = [regex]::Match($secrets.RHINO_DISCORD_WEBHOOK_URL, '^https://discord\.com/api/(?:v10/)?webhooks/([1-9][0-9]{16,19})/[A-Za-z0-9_-]{32,128}$')
  if (-not $id.Success -or $secrets.RESEND_API_KEY -cnotmatch '^re_[A-Za-z0-9_-]+$' -or
      $secrets.RESEND_WEBHOOK_SECRET -cnotmatch '^whsec_[A-Za-z0-9+/=_-]+$') { throw 'A credential has an unexpected format or webhook identity.' }
  try {
    $hook = Invoke-RestMethod -Uri $secrets.RHINO_DISCORD_WEBHOOK_URL -Method Get -MaximumRedirection 0 -TimeoutSec 8 -Verbose:$false -Debug:$false
    if ($hook.id -cne $id.Groups[1].Value -or $hook.channel_id -cne $channel -or $hook.guild_id -cne $guild -or
        $hook.type -ne 1 -or $hook.name -cnotin @('HRDE','HRDE — Helping Rhino Do Everything')) {
      throw 'The webhook does not match the expected HRDE identity.'
    }
  } catch { throw 'HRDE verification failed. Check the server ID, restricted channel, and replacement webhook.' }
  finally { $hook = $null }
  $metadata = @{ databaseId = $db.uuid; guildId = $guild; webhookId = $id.Groups[1].Value; roleIds = $roleIds;
    mentionable = $mentionable; assignmentAudiences = $assignments; restrictedChannelConfirmed = $true }
  $prepare = Join-Path $root 'scripts/prepare-epic-l-policy2-b10e.mjs'
  $packagePath = $metadata | ConvertTo-Json -Depth 5 -Compress | & node $prepare --metadata-stdin
  if ($LASTEXITCODE -ne 0 -or -not $packagePath) { throw 'Could not prepare the isolated seed and routing package.' }
  $routingPath = Join-Path $packagePath.Trim() 'routing.json'
  $manifest = Get-Content -LiteralPath (Join-Path $packagePath.Trim() 'manifest.json') -Raw | ConvertFrom-Json
  if ((Get-FileHash -LiteralPath $routingPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.routingDigest) { throw 'Proof routing digest mismatch.' }
  $secrets.RESEND_CORRELATION_KEY = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
  $secrets.NOTIFICATION_ROUTING_CONFIG = Get-Content -LiteralPath $routingPath -Raw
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
  New-Item -ItemType File -Path (Join-Path $packagePath.Trim() 'bindings-uploaded') | Out-Null
  Write-Output 'B10E private configuration complete.'
} finally { $secrets.Clear() }
