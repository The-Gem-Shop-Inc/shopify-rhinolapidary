param(
  [Parameter(Mandatory)]
  [ValidatePattern('^[1-9][0-9]{16,19}$')]
  [string]$ChannelId,
  [Parameter(Mandatory)]
  [switch]$ConfirmRestrictedChannelAndReplacement,
  [ValidatePattern('^[1-9][0-9]{16,19}$')]
  [string]$ExistingMessageId
)

if (-not $ConfirmRestrictedChannelAndReplacement.IsPresent) {
  throw 'Confirm the restricted channel and replacement credential before running the proof.'
}
$secret = Read-Host 'RHINO_DISCORD_WEBHOOK_URL (replacement, hidden)' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
  $info = [Diagnostics.ProcessStartInfo]::new()
  $info.FileName = (Get-Command node -CommandType Application | Select-Object -First 1).Source
  $info.WorkingDirectory = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
  $info.UseShellExecute = $false
  $info.RedirectStandardInput = $true
  foreach ($debugVariable in 'NODE_DEBUG', 'NODE_DEBUG_NATIVE', 'NODE_OPTIONS') {
    [void]$info.EnvironmentVariables.Remove($debugVariable)
  }
  $info.Arguments = if ($ExistingMessageId) {
    "scripts/run-epic-l-policy2-b10b.mjs --reconcile $ChannelId --restricted-channel-confirmed $ExistingMessageId"
  } else {
    "scripts/run-epic-l-policy2-b10b.mjs --send $ChannelId --restricted-channel-confirmed"
  }
  $child = [Diagnostics.Process]::Start($info)
  try {
    $child.StandardInput.WriteLine([Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer))
    $child.StandardInput.Close()
    $child.WaitForExit()
    if ($child.ExitCode -ne 0) { throw 'HRDE proof stopped. Review the sanitized status above.' }
  } finally { $child.Dispose() }
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  $secret.Dispose()
}
