Set-Location "C:\Users\Wigny\saham-intelligence"
& npx tsc --noEmit -p tsconfig.worker.json 2>&1 | Select-Object -First 100