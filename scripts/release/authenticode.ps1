$ErrorActionPreference = 'Stop'
if (-not $env:WINDOWS_CERTIFICATE) {
    if ($env:WINDOWS_CERTIFICATE_PASSWORD -or $env:REQUIRE_AUTHENTICODE -eq 'true') {
        throw 'Missing Authenticode certificate'
    }
    Write-Host '::warning::Authenticode is not configured'
    exit 0
}
$certificate = $null
try {
    $bytes = [Convert]::FromBase64String($env:WINDOWS_CERTIFICATE)
    $certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new(
        $bytes, $env:WINDOWS_CERTIFICATE_PASSWORD,
        [Security.Cryptography.X509Certificates.X509KeyStorageFlags]::UserKeySet)
    if (-not $certificate.HasPrivateKey) { throw 'Missing signing identity' }
    $files = Get-ChildItem -LiteralPath payload -File | Where-Object Extension -In '.exe','.msi'
    if (-not $files) { throw 'No installers' }
    foreach ($file in $files) {
        $result = Set-AuthenticodeSignature -LiteralPath $file.FullName -Certificate $certificate -HashAlgorithm SHA256 -TimestampServer 'http://timestamp.digicert.com'
        if ($result.Status -ne 'Valid' -or -not $result.TimeStamperCertificate -or $result.SignerCertificate.Thumbprint -ne $certificate.Thumbprint) {
            throw 'Invalid Authenticode signature or timestamp'
        }
    }
} finally {
    if ($certificate) { $certificate.Dispose() }
    if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }
    Remove-Item Env:WINDOWS_CERTIFICATE, Env:WINDOWS_CERTIFICATE_PASSWORD -ErrorAction SilentlyContinue
}
