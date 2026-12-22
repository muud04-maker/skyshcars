const test=require('node:test'),assert=require('node:assert/strict'),load=require('./lib.cjs');
const {inspectTurn,shortPrice}=load('ai-rules/turn-review.js');
const cars=[{id:1,stock_no:'A559',model_year:2021,brand:'Kawasaki',model:'Ninja 400',price_usd:3594,category:'motorcycle',exact_photo_count:3},
{id:2,stock_no:'A558',model_year:2018,brand:'BMW',model:'X1',price_usd:11606,category:'car',exact_photo_count:2}];
const policy={shipping:{car_min:1200,car_max:2000,motorcycle_min:300,motorcycle_max:500}};
const inspect=(text,words='How much?',prior=0,extra={})=>inspectTurn({text,...extra},words,cars,1,policy,prior);
test('catalogue price must belong to the cited vehicle',()=>{
 assert.deepEqual(inspect('2021 Kawasaki Ninja 400 $3,594 (A559)\n2018 BMW X1 $11,606 (A558)').issues,[]);
 assert.ok(inspect('2021 Kawasaki Ninja 400 $11,606 (A559)').issues.includes('price_mismatch'));
 assert.ok(inspect('The price is $2,490','I offer $2,490').issues.length);
});
test('negotiated final price cannot be discounted twice',()=>{
 assert.equal(inspect('Final price $3,494','last price?').finalOffer,3494);
 assert.ok(inspect('Final price $3,494','last price?',3544).issues.length);
 assert.ok(inspect('Final price $3,493','last price?').issues.length);
});
test('verify freight category, photo identity and payment authority',()=>{
 assert.deepEqual(inspect('Estimated shipping $300–$500').issues,[]);
 assert.ok(inspect('Shipping $1,200–$2,000').issues.length);
 assert.ok(inspect('Payment received').issues.length);
 assert.ok(inspect('Here you go','that motorcycle',0,{photoPlan:{status:'sending',vehicleId:2}}).issues.length);
});
test('customer-facing wording uses model and price',()=>{
 for(const lang of ['en','fr','ar','so','zh'])assert.match(shortPrice(cars[0],lang),/Ninja 400.*3,594/);
 assert.ok(inspect('Send me the stock number').issues.includes('stock_request'));
});
test('wrong model year is blocked before send but budget numbers are not years',()=>{
 assert.ok(inspect('The 2021 Kawasaki Ninja 400 is $3,594. Would you like the photos?','Do you have a 2013 Kawasaki Ninja 400?').issues.includes('vehicle_year_mismatch'));
 assert.ok(!inspect('The 2021 Kawasaki Ninja 400 is $3,594.','I have $2,000 for a Kawasaki Ninja 400').issues.includes('vehicle_year_mismatch'));
 assert.ok(!inspect('The 2021 Kawasaki Ninja 400 is $3,594.','budget 2000 for a Kawasaki Ninja 400').issues.includes('vehicle_year_mismatch'));
});
test('legitimate two-vehicle French ad reply is not blocked',()=>{
 const d='Bonjour ! Vous avez vu notre annonce avec la Kawasaki Ninja 400 2021 à 3 594 USD et la BMW X1 xDrive20Li 2018 à 11 606 USD. Laquelle des deux vous intéresse ?';
 assert.deepEqual(inspect(d,'Bonjour ! Puis-je en savoir plus à ce sujet ?').issues,[]);
});
