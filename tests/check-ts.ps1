Set-Location "C:\Users\Wigny\saham-intelligence"
& npx tsc --project tsconfig.worker.json --noEmit 2>&1 | Select-Object -First 50