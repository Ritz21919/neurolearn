# add_firewall_rule.ps1
# Self-elevating script to add a Windows Firewall rule allowing inbound TCP 5000 on Private profile.

if (-not ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltinRole] "Administrator")) {
    Write-Host "Requesting elevation..."
    Start-Process powershell -Verb runAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    exit
}

try {
    $name = "Allow Flask 5000"
    $existing = Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
    if (-not $existing) {
        New-NetFirewallRule -DisplayName $name -Direction Inbound -LocalPort 5000 -Protocol TCP -Action Allow -Profile Private -ErrorAction Stop
        Write-Host "Firewall rule created: $name"
    } else {
        Write-Host "Firewall rule already exists: $name"
    }
} catch {
    Write-Error "Failed to add firewall rule: $_"
    exit 1
}
