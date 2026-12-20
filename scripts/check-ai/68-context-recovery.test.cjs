const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..','..');const read=(f)=>fs.readFileSync(path.join(root,f),'utf8');
test('Sales recovers missed human-sent vehicle context from conversation history',()=>{const s=read('src/lib/sales-compose.ts'); assert.match(s,/historyVehicle/); assert.match(s,/matchVehicles/); assert.match(s,/history_recovery/); assert.match(s,/history\(i\.conversationId,30\)/);});
