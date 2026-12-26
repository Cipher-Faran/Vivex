$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$relativePaths = @('Portable/Vivex.exe', 'Portable/Vivex.zip', 'Setup/Vivex Setup.exe')
$lines = foreach ($relativePath in $relativePaths) {
    $artifactPath = Join-Path $repoRoot $relativePath
    $hash = (Get-FileHash -LiteralPath $artifactPath -Algorithm SHA256).Hash.ToLowerInvariant()
    '{0}  {1}' -f $hash, $relativePath
}
[IO.File]::WriteAllText((Join-Path $repoRoot 'checksums.sha256'), ($lines -join "`n") + "`n", [Text.UTF8Encoding]::new($false))
Write-Output 'Updated checksums.sha256 for the three supplied distribution files.'
