$ErrorActionPreference = 'Stop'
$fetchScript = Join-Path $PSScriptRoot '../scripts/fetch-ecl27-winter-rosters.ps1'
$testOutput = [IO.Path]::GetTempFileName()
try {
    # Run the actual fetcher against deterministic HTML, without network calls.
    $global:winterFetchTestEntryCount = 3
    $global:winterFetchTestRosterHtml = '<table class="roster-table"><a href="https://sportsgamer.gg/players/3417"><b>Butlerakis_81</b></a><a href="https://sportsgamer.gg/players/2882"><b>Red09Dragon08</b></a></table><table class="roster-table"><a href="https://sportsgamer.gg/players/3417"><b>Butlerakis_81</b></a></table><p><b>Captains:</b><a href="https://sportsgamer.gg/players/3417">Captain</a></p>'
    function Invoke-WebRequest {
        param($Uri,$TimeoutSec)
        if ($Uri -match '/teams/7136$') { return @{Content=$global:winterFetchTestRosterHtml} }
        $payload = @{props=@{league=@{id=535;name="ECL '27: Winter - Registration";teams=@(@{
            id=7136;name='VALHALLA VIKINGS HC';players=@(1..$global:winterFetchTestEntryCount | ForEach-Object { @{id=$_} });additionalInfo=@{division=542};logo=''
        })}}} | ConvertTo-Json -Depth 9 -Compress
        return @{Content='<div data-page="'+[Net.WebUtility]::HtmlEncode($payload)+'"></div>'}
    }
    & $fetchScript -Output $testOutput | Out-Null
    $snapshot=Get-Content $testOutput -Raw | ConvertFrom-Json
    if ($snapshot.teams[0].players.Count -ne 2) { throw 'Duplicate profile was not removed' }
    if (@($snapshot.teams[0].players | Where-Object id -eq 3417).Count -ne 1) { throw 'Player must occur exactly once' }
    foreach ($expectedCount in @(2,4)) {
        $global:winterFetchTestEntryCount=$expectedCount
        $before=Get-Content $testOutput -Raw
        $failed=$false
        try { & $fetchScript -Output $testOutput | Out-Null }
        catch { if ($_.Exception.Message -notmatch 'changed during fetch') { throw }; $failed=$true }
        if (!$failed) { throw "Mismatch with $expectedCount expected rows was accepted" }
        if ((Get-Content $testOutput -Raw) -cne $before) { throw 'Invalid fetch overwrote snapshot' }
    }
    Write-Output 'Winter roster fetch: duplicate role rows accepted, unique players exported, missing/extra rows rejected, prior snapshot preserved.'
} finally {
    Remove-Item -LiteralPath $testOutput -ErrorAction SilentlyContinue
    Remove-Variable winterFetchTestEntryCount,winterFetchTestRosterHtml -Scope Global -ErrorAction SilentlyContinue
}
