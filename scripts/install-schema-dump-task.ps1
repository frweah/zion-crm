# Zion Vocational Rehab CRM — register the weekly schema dump
#
# One dump on one evening is a snapshot; a dump every week is a practice
# (owner, 21 December 2026). This registers the job that makes it one.
#
# What it registers: a per-user scheduled task that runs
#
#     node --env-file=.env.local scripts/dump-schema.mjs
#
# from the repository folder, at 02:00 every Sunday. It needs no elevation and
# no stored password, because it runs only when this account is logged on -
# -StartWhenAvailable is what covers the Sunday the machine was asleep, and
# Task Scheduler runs the missed one at the next logon.
#
# 02:00 on a Sunday is outside the practice's working day and clear of the
# midnight screen-timing run. The dump is one read against production and is
# not covered by the daytime rule, which is about the sweeps and the two race
# checks; this is a courtesy, not a requirement.
#
# The check that notices the job stopping is
# supabase/verify_the_schema_is_dumped.sql, which the evening suite runs. It
# reads job_runs rather than the folder, because the dated files live outside
# the repository and nothing else can see them.
#
# To take it away:
#     Unregister-ScheduledTask -TaskName "Zion CRM schema dump" -Confirm:$false

param(
    [string]$TaskName = 'Zion CRM schema dump',
    [int]$Hour = 2,
    [string]$DayOfWeek = 'Sunday'
)

$ErrorActionPreference = 'Stop'

# The repository is the folder above this script. Worked out here rather than
# assumed, so the task is registered against wherever the clone actually is.
$Repo = Split-Path -Parent $PSScriptRoot
$Script = Join-Path $Repo 'scripts\dump-schema.mjs'
$EnvFile = Join-Path $Repo '.env.local'

if (-not (Test-Path -LiteralPath $Script)) { throw "not found: $Script" }
if (-not (Test-Path -LiteralPath $EnvFile)) {
    throw ".env.local is not beside the repository at $Repo - the job reads the database credentials from it"
}

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'node is not on PATH for this account' }

# -WorkingDirectory is what makes --env-file=.env.local resolve, and what makes
# the script find ../zion-schema-snapshots.
$action = New-ScheduledTaskAction -Execute $node `
    -Argument '--env-file=.env.local scripts/dump-schema.mjs' `
    -WorkingDirectory $Repo

$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $DayOfWeek `
    -At ([datetime]::Today.AddHours($Hour))

$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30) `
    -MultipleInstances IgnoreNew

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue

Register-ScheduledTask -TaskName $TaskName `
    -Description 'Takes a schema-only pg_dump of the production database to the dated folder beside the repository, weekly. Reads only; writes nothing to the database but its own line in job_runs.' `
    -Action $action -Trigger $trigger -Settings $settings `
    -RunLevel Limited | Out-Null

$t = Get-ScheduledTask -TaskName $TaskName
$i = Get-ScheduledTaskInfo -TaskName $TaskName
Write-Host ''
Write-Host "  Registered: $TaskName" -ForegroundColor Green
Write-Host "  State:      $($t.State)"
Write-Host "  Next run:   $($i.NextRunTime)"
Write-Host "  Runs:       $node --env-file=.env.local scripts/dump-schema.mjs"
Write-Host "  From:       $Repo"
Write-Host ''
Write-Host '  The suite notices if it stops: supabase/verify_the_schema_is_dumped.sql'
