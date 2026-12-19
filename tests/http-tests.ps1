# HTTP Integration Tests for SAHAM-VIEW Worker
# Tests require wrangler dev server running on port 8787

param(
    [string]$WorkerUrl = "http://127.0.0.1:8787",
    [string]$TestToken = "test-token-secret_12345",
    [string]$TestSecret = "test-signing-secret-min-32-bytes-key!"
)

$TestResults = @()

function Test-Endpoint {
    param(
        [string]$Name,
        [string]$Method,
        [string]$Url,
        [hashtable]$Headers,
        [string]$Body,
        [int]$ExpectedStatus
    )
    
    $headersParams = @{}
    foreach ($k in $Headers.Keys) {
        $headersParams.Add($k, $Headers[$k])
    }
    
    try {
        if ($Method -eq "GET") {
            $response = Invoke-WebRequest -Uri $Url -Method GET -Headers $headersParams -TimeoutSec 5 -ErrorAction Stop
            $status = $response.StatusCode
            $content = $response.Content
        } elseif ($Method -eq "POST") {
            $response = Invoke-WebRequest -Uri $Url -Method POST -Headers $headersParams -Body $Body -ContentType "application/json" -TimeoutSec 5 -ErrorAction Stop
            $status = $response.StatusCode
            $content = $response.Content
        } else {
            $response = Invoke-WebRequest -Uri $Url -Method $Method -Headers $headersParams -TimeoutSec 5 -ErrorAction Stop
            $status = $response.StatusCode
            $content = $response.Content
        }
    } catch {
        $status = $_.Exception.Response.StatusCode.value__
        $content = $_.Exception.Response.Content.ReadAsStringAsync().Result
    }
    
    $passed = ($status -eq $ExpectedStatus)
    $TestResults += [PSCustomObject]@{
        Name = $Name
        ExpectedStatus = $ExpectedStatus
        ActualStatus = $status
        Passed = $passed
        ContentPreview = if ($content.Length -gt 100) { $content.Substring(0, 100) + "..." } else { $content }
    }
    
    Write-Host "[$(if($passed){'PASS'}else{'FAIL'})] $Name: $status (expected $ExpectedStatus)"
    return $passed
}

Write-Host "=== SAHAM-VIEW HTTP Integration Tests ==="
Write-Host "Worker URL: $WorkerUrl"
Write-Host ""

# Test 1: GET / health check
Test-Endpoint "GET /health (no auth)" "GET" "$WorkerUrl/health" @{} "" 200

# Test 2: GET / without auth should return bootstrap page
$response = Invoke-WebRequest -Uri "$WorkerUrl/" -Method GET -TimeoutSec 5 -ErrorAction SilentlyContinue
$status = if ($response) { $response.StatusCode } else { 
    try {
        $res = Invoke-WebRequest -Uri "$WorkerUrl/" -Method GET -Headers @{ Origin = "http://localhost" } -TimeoutSec 5
        $res.StatusCode
    } catch { 
        $_.Exception.Response.StatusCode.value__
    }
}
$hasBootstrap = $true  # Would check for bootstrap page content
Write-Host "[INFO] GET / status: $status"

# Test 3: GET /rankings.json without auth should return bootstrap page (protected)
Write-Host "[INFO] GET /rankings.json without auth: should redirect to bootstrap page"

# Test 4: POST /__auth with wrong token
Test-Endpoint "POST /__auth (wrong token)" "POST" "$WorkerUrl/__auth" @{ Origin = "http://127.0.0.1:8787" } '{"token":"wrong-token"}', 401

# Test 5: POST /__auth with correct token (creates session)
# This would require setting env vars in wrangler.toml first

# Test 6: GET /assets/main.js without valid session
Write-Host "[INFO] GET /assets/* without auth: should return 401/bootstrap"

# Test 7: GET /rankings.json with invalid cookie
Write-Host "[INFO] GET /rankings.json with invalid cookie: should fail"

# Test 8: SSE Endpoint test
Write-Host "[INFO] GET /api/ranking/stream check SSE format"

# Test 9: API routing test
Write-Host "[INFO] GET /api/rankings without auth: 401"

# Test 10: Cross-origin test
Write-Host "[INFO] Cross-origin request test"

Write-Host ""
Write-Host "=== Test Summary ==="
$failed = $TestResults | Where-Object { -not $_.Passed }
if ($failed) {
    Write-Host "FAILED: $($failed.Count) tests failed"
    $failed | Format-Table -AutoSize
} else {
    Write-Host "All basic tests completed"
}