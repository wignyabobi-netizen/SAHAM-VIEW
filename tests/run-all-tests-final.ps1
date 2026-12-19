Set-Location "C:\Users\Wigny\saham-intelligence"

$allPassed = $true

Write-Host "=== SECURITY TESTS ==="
& node "C:\Users\Wigny\saham-intelligence\tests\security-check.js"
if ($LASTEXITCODE -ne 0) { $allPassed = $false }

Write-Host "`n=== WORKER VALIDATION ==="
& node "C:\Users\Wigny\saham-intelligence\tests\worker-validation.js"
if ($LASTEXITCODE -ne 0) { $allPassed = $false }

Write-Host "`n=== INTEGRATION TESTS ==="
& node "C:\Users\Wigny\saham-intelligence\tests\integration-test.js"
if ($LASTEXITCODE -ne 0) { $allPassed = $false }

Write-Host "`n=== PUBLISH ENDPOINT TESTS ==="
& node "C:\Users\Wigny\saham-intelligence\tests\publish-endpoint.test.js"
if ($LASTEXITCODE -ne 0) { $allPassed = $false }

Write-Host "`n=== TYPESCRIPT CHECK ==="
& npx tsc --noEmit -p tsconfig.worker.json 2>&1 | Select-Object -First 50
if ($LASTEXITCODE -ne 0) { $allPassed = $false }

Write-Host "`n=== BUILD CHECK ==="
& npm run build 2>&1 | Select-Object -First 50
if ($LASTEXITCODE -ne 0) { $allPassed = $false }

if ($allPassed) {
    Write-Host "`n=== ALL TESTS PASSED ===" -ForegroundColor Green
} else {
    Write-Host "`n=== SOME TESTS FAILED ===" -ForegroundColor Red
}