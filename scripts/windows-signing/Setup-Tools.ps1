$ErrorActionPreference = 'Stop'
$uri = 'https://github.com/Le-Syl21/ssign/releases/download/v0.1.12/ssign-windows-x86_64.zip'
$sha256 = '3f0b435fc705d3ab9009633abb7ea08f8975decafcf36d704c0f0a12efc461e7'
$archive = Join-Path $env:RUNNER_TEMP 'ssign.zip'
$tools = Join-Path $env:RUNNER_TEMP 'opentv-signing-tools'
Invoke-WebRequest -Uri $uri -OutFile $archive -MaximumRetryCount 2
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $sha256) {
    throw 'ssign release ZIP failed SHA-256 verification.'
}
Expand-Archive -LiteralPath $archive -DestinationPath $tools
$ssign = Join-Path $tools 'ssign.exe'
& $ssign --version
if ($LASTEXITCODE -ne 0) { throw 'Cannot run ssign.' }

$verifier = "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.0.26100.0\x64\signtool.exe"
if (!(Test-Path -LiteralPath $verifier -PathType Leaf)) { throw 'Windows SDK 10.0.26100.0 x64 SignTool not found.' }
$signature = Get-AuthenticodeSignature -LiteralPath $verifier
if ($signature.Status -ne 'Valid' -or
    $signature.SignerCertificate.GetNameInfo('SimpleName', $false) -ne 'Microsoft Corporation' -or
    $signature.SignerCertificate.GetNameInfo('SimpleName', $true) -notmatch '^Microsoft (Windows )?Code Signing PCA \d{4}$') {
    throw 'Windows SDK SignTool does not have a valid Microsoft signature.'
}

# ssign v0.1.12 always saves its bearer token. Protect the directory and
# all descendants before any credentials are available to the signing step.
$name = 'opentv-signing-' + [guid]::NewGuid().ToString('N')
$dir = New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP $name)
"session=$name" >> $env:GITHUB_OUTPUT
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
    $sid, 'FullControl', 'ContainerInherit, ObjectInherit', 'None', 'Allow'))
Set-Acl -LiteralPath $dir.FullName -AclObject $acl
$actual = Get-Acl -LiteralPath $dir.FullName
$rules = $actual.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
if (!$actual.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference -ne $sid) {
    throw 'Failed to restrict the Certum session to the runner account.'
}
"ssign=$ssign" >> $env:GITHUB_OUTPUT
"signtool=$verifier" >> $env:GITHUB_OUTPUT
