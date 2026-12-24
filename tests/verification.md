# Verification Script

Run this script to verify the fix works:

```bash
cd C:\Users\Wigny\saham-intelligence

# Test 1: Check if data.json exists at the expected URL
curl -s https://saham-view-bobi-m2m99psyf-bobi25.vercel.app/data.json | head -50

# Test 2: Check if market_status endpoint works
curl -s https://saham-intelligence-nine.vercel.app/api/market_status | head -20

# Test 3: Check if rankings endpoint works
curl -s https://saham-intelligence-nine.vercel.app/api/ranking | head -20
```

Then open browser and navigate to:
- https://saham-view-bobi-m2m99psyf-bobi25.vercel.app/

Check console for errors and verify:
1. Market Status shows CLOSED (it's Sunday)
2. Data Status shows LIVE_VERIFIED or UNAVAILABLE
3. No black screen
4. Live updates every 5 seconds (no page reload)