const test=require('node:test');const assert=require('node:assert/strict');const load=require('./lib.cjs');
const i=load('intent.js'); const rp=load('ai-rules/reply-policy.js');
test('Motorbike and Arabic buying intent are requests, never ack_only',()=>{
  assert.equal(i.isRequest('Motorbike'),true);
  assert.equal(i.isRequest('نعم اريد'),true);
  assert.equal(i.isRequest('ادا كان دفع بالتقسيط ساشتري z1000'),true);
  assert.equal(rp.decideReply({burst:[{type:'text',words:'Motorbike'}],firstContact:false,lastOutbound:null}).reply,true);
  assert.equal(rp.decideReply({burst:[{type:'text',words:'نعم اريد'}],firstContact:false,lastOutbound:null}).reply,true);
});
test('a question with trailing welcome links still counts as asked',()=>{
  const long='Which vehicle do you want?\n\nJoin our WhatsApp group: https://chat.whatsapp.com/x\nSee more vehicles: https://skyshcars.com';
  assert.equal(rp.decideReply({burst:[{type:'text',words:'Motorbike'}],firstContact:false,lastOutbound:long}).reply,true);
});
test('a photo caption after a question does not erase the question',()=>{
  const d=rp.decideReply({burst:[{type:'text',words:'Z1000'}],firstContact:false,lastOutbound:'[Sent exact photos of A336] 3 photos',recentOutbound:['هل تريد هذه الدراجة؟','https://...','[Sent exact photos of A336] 3 photos']});
  assert.equal(d.reply,true); assert.equal(d.reason,'answer_to_our_question');
  assert.equal(rp.decideReply({burst:[{type:'text',words:'thanks'}],firstContact:false,lastOutbound:'[Sent exact photos]',recentOutbound:['هل تريد هذه الدراجة؟','[Sent exact photos]']}).reply,false);
});


test('imperative and French/Arabic questions still count as asked',()=>{
  const rp=load('ai-rules/reply-policy.js');
  assert.equal(rp.weAskedQuestion('Tell me your budget or preferred brand and I will narrow it down.'),true);
  assert.equal(rp.weAskedQuestion('Dites-nous votre budget approximatif et la ville de destination.'),true);
  assert.equal(rp.weAskedQuestion('ما هو نوع الدراجة التي تريدها؟'),true);
  assert.equal(rp.weAskedQuestion('Thank you for choosing Sky Cars.'),false);
  assert.equal(rp.decideReply({burst:[{type:'text',words:'500000 Fca'}],firstContact:false,lastOutbound:'Tell me your budget or preferred brand and I will narrow it down.'}).reply,true);
});
