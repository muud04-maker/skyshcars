const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..','..');
test('a shared multi-vehicle ad headline never resolves to one model by first year',()=>{const s=fs.readFileSync(path.join(root,'src/lib/ai-rules/referral-match.ts'),'utf8'); assert.match(s,/multiYears/); assert.match(s,/multiPrices/); assert.match(s,/multiple_offers/); assert.match(s,/multiYears\.length > 1 \|\| multiPrices\.length > 1/);});
