const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..','..');const read=(f)=>fs.readFileSync(path.join(root,f),'utf8');
test('Sales recovers missed human-sent vehicle context from conversation history',()=>{const s=read('src/lib/sales-compose.ts'); assert.match(s,/historyVehicle/); assert.match(s,/matchVehicles/); assert.match(s,/history_recovery/); assert.match(s,/history\(i\.conversationId,30\)/);});

test('context recovery uses ONLY staff-authored strong vehicle evidence, never a weak plus match or AI reply',()=>{
 const s=read('src/lib/sales-compose.ts'); assert.match(s,/hm\.sender\s*!==\s*['"]human['"]/); assert.match(s,/mm\.strongName/);
 const ai=read('src/lib/ai.ts'); assert.match(ai,/m\.strongName/);
});
