Set-Location "C:\Users\Wigny\saham-intelligence"
& npx wrangler deploy --dry-run 2>&1 | Select-Object -First 100