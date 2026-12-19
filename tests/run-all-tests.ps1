Set-Location "C:\Users\Wigny\saham-intelligence"

Write-Host "=== Running Security Tests ==="
& node "C:\Users\Wigny\saham-intelligence\tests\security-check.js"

Write-Host "`n=== Running Worker Validation ==="
& node "C:\Users\Wigny\saham-intelligence\tests\worker-validation.js"

Write-Host "`n=== Running Worker Auth Tests ==="
& npx vitest run tests/worker-auth.test.ts --reporter=verbose