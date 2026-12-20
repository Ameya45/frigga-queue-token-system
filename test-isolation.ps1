param(
    [string]$BaseUrl = "http://localhost:5000/api"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

function Invoke-Api {
    param(
        [string]$Method,
        [string]$Path,
        [string]$Token = "",
        [hashtable]$Body = $null
    )

    $headers = @{}
    if ($Token) {
        $headers["Authorization"] = "Bearer $Token"
    }

    $params = @{
        Method          = $Method
        Uri             = "$BaseUrl$Path"
        Headers         = $headers
        UseBasicParsing = $true
    }

    if ($null -ne $Body) {
        $params["ContentType"] = "application/json"
        $params["Body"] = ($Body | ConvertTo-Json -Depth 5)
    }

    try {
        $response = Invoke-WebRequest @params
        $json = $null
        if ($response.Content) {
            $json = $response.Content | ConvertFrom-Json
        }
        return [PSCustomObject]@{
            StatusCode = [int]$response.StatusCode
            Data       = $json
        }
    }
    catch [System.Net.WebException] {
        $resp = $_.Exception.Response
        if ($null -eq $resp) {
            throw
        }
        $statusCode = [int]$resp.StatusCode
        $rawBody = $_.ErrorDetails.Message
        if (-not $rawBody) {
            $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
            $rawBody = $reader.ReadToEnd()
            $reader.Close()
        }

        $json = $null
        if ($rawBody) {
            try { $json = $rawBody | ConvertFrom-Json } catch { $json = $rawBody }
        }
        return [PSCustomObject]@{
            StatusCode = $statusCode
            Data       = $json
        }
    }
}

$runId = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$aliceEmail = "alice.$runId@example.com"
$bobEmail = "bob.$runId@example.com"

Write-Host "=== 1. Register two new users (Alice and Bob) ===" -ForegroundColor Cyan
$aliceReg = Invoke-Api -Method "POST" -Path "/auth/register" -Body @{
    name     = "Alice"
    email    = $aliceEmail
    password = "Password123!"
}
Write-Host "POST /auth/register (Alice): Status $($aliceReg.StatusCode)"
if ($aliceReg.StatusCode -ne 201) {
    throw "Failed to register Alice"
}
$aliceToken = $aliceReg.Data.token

$bobReg = Invoke-Api -Method "POST" -Path "/auth/register" -Body @{
    name     = "Bob"
    email    = $bobEmail
    password = "Password123!"
}
Write-Host "POST /auth/register (Bob):   Status $($bobReg.StatusCode)"
if ($bobReg.StatusCode -ne 201) {
    throw "Failed to register Bob"
}
$bobToken = $bobReg.Data.token

Write-Host "`n=== 2. Create a task as Alice ===" -ForegroundColor Cyan
$createTask = Invoke-Api -Method "POST" -Path "/tasks" -Token $aliceToken -Body @{
    title       = "Alice private task"
    description = "Should never be accessed by Bob"
    priority    = "high"
    dueDate     = "2027-01-15T10:00:00.000Z"
}
Write-Host "POST /tasks (Alice): Status $($createTask.StatusCode)"
if ($createTask.StatusCode -ne 201) {
    throw "Failed to create task as Alice"
}
$taskId = $createTask.Data.task.id
Write-Host "Created task ID: $taskId"

Write-Host "`n=== 3. Try to view, edit, complete, and delete Alice's task using Bob's token ===" -ForegroundColor Cyan
$bobList = Invoke-Api -Method "GET" -Path "/tasks" -Token $bobToken
Write-Host "GET    /tasks (Bob list):               Status $($bobList.StatusCode) (tasks returned: $($bobList.Data.tasks.Count))"

$bobView = Invoke-Api -Method "GET" -Path "/tasks/$taskId" -Token $bobToken
Write-Host "GET    /tasks/$taskId (Bob):  Status $($bobView.StatusCode) ($($bobView.Data.message))"

$bobEdit = Invoke-Api -Method "PATCH" -Path "/tasks/$taskId" -Token $bobToken -Body @{
    title    = "Hacked by Bob"
    priority = "low"
}
Write-Host "PATCH  /tasks/$taskId (Bob):  Status $($bobEdit.StatusCode) ($($bobEdit.Data.message))"

$bobComplete = Invoke-Api -Method "PATCH" -Path "/tasks/$taskId/complete" -Token $bobToken
Write-Host "PATCH  /tasks/$taskId/complete (Bob): Status $($bobComplete.StatusCode) ($($bobComplete.Data.message))"

$bobDelete = Invoke-Api -Method "DELETE" -Path "/tasks/$taskId" -Token $bobToken
Write-Host "DELETE /tasks/$taskId (Bob):  Status $($bobDelete.StatusCode) ($($bobDelete.Data.message))"

Write-Host "`n=== 4. Fetch the task as Alice to confirm it is unchanged ===" -ForegroundColor Cyan
$aliceFetch = Invoke-Api -Method "GET" -Path "/tasks/$taskId" -Token $aliceToken
Write-Host "GET    /tasks/$taskId (Alice): Status $($aliceFetch.StatusCode)"
Write-Host "Task state:"
$aliceFetch.Data.task | Format-List id, title, description, priority, completed, completedAt, dueDate
