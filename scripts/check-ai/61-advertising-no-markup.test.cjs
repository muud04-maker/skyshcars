const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..','..');const read=f=>fs.readFileSync(path.join(root,f),'utf8');
test('advertisement campaigns support target country and are included in all three agent snapshots',()=>{
  const ac=read('src/lib/ad-campaigns.ts'); assert.match(ac,/target_country/);
  assert.match(ac,/recentActiveAdContext/);
  const ctl=read('src/lib/agent-control.ts'); assert.match(ctl,/const advertisements = await import\('\.\/ad-campaigns'\)/);
  assert.match(ctl,/advertisements, source:/);
  const ai=read('src/lib/ai.ts'); assert.match(ai,/ACTIVE MANUALLY-MANAGED ADVERTISEMENTS/);
  assert.match(read('src/app/admin/campaigns/CampaignsClient.tsx'),/Target country/);
});
test('organic facebook publication uses at least three genuine photos and a structured caption',()=>{
  const s=read('src/lib/social.ts');
  assert.match(s,/exactSocialPhotos/);
  assert.match(s,/exactPhotos\.length < 3/);
  assert.match(s,/attached_media: uploadedMedia/);
  assert.match(s,/published: false/);
  assert.match(s,/organicFacebookCaption/);
  assert.match(s,/View full details and photos: \$\{vehicleUrl\}/);
  assert.match(s,/const vehicleUrl = `\$\{SITE\}\/vehicles\/\$\{v\.id\}`/);
  assert.doesNotMatch(s,/https:\/\/wa\.me\//);
  assert.match(s,/photo_count:exactPhotos.length/);
});
test('no paid-advertising create/activate/budget controls are introduced in the agent code paths',()=>{
  const s=read('src/lib/social.ts');
  assert.doesNotMatch(s,/\/adcampaigns|adbudget|adset|act_\d+/);
  const ad=read('src/lib/ad-campaigns.ts');
  assert.doesNotMatch(ad,/createAd|activateAd|adBudget|adAccount/);
});


test('ad campaign insert column count matches values and last-success uses a real column',()=>{
  const ac=read('src/lib/ad-campaigns.ts');
  const ins=ac.match(/INSERT INTO ai_ad_campaigns\(([\s\S]*?)\)\s*VALUES\(([^)]*)\)/);
  assert.ok(ins);
  assert.equal(ins[1].split(',').length,11);
  assert.equal((ins[2].match(/\?/g)||[]).length,11);
  const gr=read('src/lib/group-reader.ts');
  assert.match(gr,/MAX\(COALESCE\(finished_at,started_at\)\)/);
  assert.doesNotMatch(gr,/MAX\(created_at\) at FROM whatsapp_sync_runs/);
});
