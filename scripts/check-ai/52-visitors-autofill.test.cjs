const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const load = require('./lib.cjs');

const root = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('visitor countries come from trusted hosted request headers and are never invented', () => {
  const visitors = load('visitor-analytics');
  assert.deepEqual(visitors.countryFromHeaders(new Headers({ 'cf-ipcountry': 'ke' })), {
    code: 'KE', name: 'Kenya', source: 'cloudflare',
  });
  assert.equal(visitors.countryFromHeaders(new Headers({ 'x-country-code': 'XX' })).code, null);
  assert.equal(visitors.countryFromHeaders(new Headers()).source, 'unknown');
});

test('visitor intent maps real marketplace pages to useful buying and shipping labels', () => {
  const visitors = load('visitor-analytics');
  assert.equal(visitors.visitorIntent('/vehicles/42').intent, 'vehicle_details');
  assert.equal(visitors.visitorIntent('/vehicles').intent, 'vehicle_search');
  assert.equal(visitors.visitorIntent('/motorcycles').intent, 'browse_motorcycles');
  assert.equal(visitors.visitorIntent('/quote').intent, 'shipping_quote');
  assert.equal(visitors.visitorIntent('/shipping').intent, 'shipping_information');
  assert.equal(visitors.visitorIntent('/admin/whatsapp').intent, 'browsing');
});

test('visitor analytics is first-party, rate-limited, admin-readable and stores no raw IP', () => {
  const library = read('src/lib/visitor-analytics.ts');
  const publicRoute = read('src/app/api/visitors/track/route.ts');
  const adminRoute = read('src/app/api/admin/visitors/route.ts');
  const page = read('src/app/admin/visitors/page.tsx');
  const layout = read('src/app/layout.tsx');
  assert.match(library, /createHash\('sha256'\)/);
  assert.doesNotMatch(library, /INSERT[^;]*(ip_address|raw_ip)/i);
  assert.match(publicRoute, /rateLimit\(/);
  assert.match(adminRoute, /adminDenied\(\)/);
  assert.match(page, /isAdmin\(\)/);
  assert.match(layout, /<VisitorTracker\/>/);
  assert.match(read('src/app/privacy/page.tsx'), /anonymous browser identifier/);
});

test('full customer lists expose country and what the customer wants', () => {
  const context = read('src/lib/customer-context.ts');
  const history = read('src/app/admin/customer-history/CustomerHistoryClient.tsx');
  const customers = read('src/app/admin/customers/page.tsx');
  assert.match(context, /want_brand/);
  assert.match(context, /want_budget_max/);
  assert.match(context, /want_destination/);
  assert.match(history, /What they want|Wants:/);
  assert.match(customers, /AS wants/);
});

test('vehicle autofill fills every supported form field while keeping source price separate', async () => {
  const extraction = load('vehicle-extraction');
  const result = await extraction.extractSupplierVehicles(
    'Stock: SC-778\n2020 Toyota Hilux double cab pickup\nCondition: Used\nLocation: Guangzhou\nMileage: 48000 km\nEngine: 2.8L diesel\nTransmission: Automatic\nPrice: $19,500 USD',
  );
  const draft = result.vehicles[0];
  assert.equal(draft.stock_no, 'SC-778');
  assert.equal(draft.brand, 'Toyota');
  assert.equal(draft.model, 'Hilux');
  assert.equal(draft.body_type, 'pickup');
  assert.equal(draft.condition, 'Used');
  assert.equal(draft.location, 'Guangzhou');
  assert.equal(draft.price_usd, 19500);
  const form = read('src/app/admin/vehicles/_components/VehicleForm.tsx');
  assert.match(form, /draft\.body_type/);
  assert.match(form, /draft\.condition/);
  assert.match(form, /draft\.location/);
  assert.match(form, /draft\.original_description/);
  assert.match(form, /Use this advertised USD price as final price/);
});

test('publishing requires year, final price and an approved photo through normal save, status changes and bulk updates', () => {
  const form = read('src/app/admin/vehicles/_components/VehicleForm.tsx');
  const api = read('src/app/api/admin/vehicles/route.ts');
  const bulk = read('src/app/api/admin/vehicles/bulk/route.ts');
  assert.match(form, /if \(desiredStatus === 'available'\)/);
  assert.match(form, /Year is required before publishing/);
  assert.match(form, /Approved selling price is required before publishing/);
  assert.match(form, /At least one original vehicle photo is required before publishing/);
  assert.match(api, /PUBLISH_VALIDATION/);
  assert.match(api, /m\.media_type='image' AND m\.review_status='approved'|media_type='image' AND review_status='approved'/);
  assert.match(bulk, /m\.media_type='image' AND m\.review_status='approved'/);
});

test('Today\'s Advertisements supports priority, custom AI instructions and associated inquiries', () => {
  const ads = read('src/lib/ad-campaigns.ts');
  const ui = read('src/app/admin/campaigns/CampaignsClient.tsx');
  const referral = read('src/lib/referrals.ts');
  for (const field of ['ai_instructions', 'priority', 'inquiry_count', 'last_inquiry_at']) {
    assert.match(ads, new RegExp(field));
  }
  assert.match(ui, /Today&apos;s Advertisements/);
  assert.match(ui, /Advertisement priority/);
  assert.match(ui, /Custom AI instructions/);
  assert.match(referral, /campaignInstructions/);
});

test('visitor dashboard distinguishes anonymous visitors and measures identifiable site actions', () => {
  const library = read('src/lib/visitor-analytics.ts');
  const ui = read('src/app/admin/visitors/VisitorsClient.tsx');
  const tracker = read('src/components/VisitorTracker.tsx');
  for (const field of ['week_visitors', 'month_visitors', 'returning_visitors', 'popularVehicles', 'whatsapp_clicks', 'conversion_rate', 'identified_customers']) {
    assert.match(library + ui, new RegExp(field));
  }
  assert.match(tracker, /whatsapp_click/);
  assert.match(tracker, /quote_submit/);
  assert.match(library, /INTERVAL 180 DAY/);
});

test('customer CRM keeps staff-owned sales and follow-up status separate from AI memory', () => {
  const context = read('src/lib/customer-context.ts');
  const api = read('src/app/api/admin/customer-history/[id]/route.ts');
  const ui = read('src/app/admin/customer-history/CustomerHistoryClient.tsx');
  assert.match(context, /setCustomerStatus/);
  assert.match(context, /sales_status/);
  assert.match(context, /follow_up_status/);
  assert.match(api, /update_status/);
  assert.match(ui, /Save CRM status/);
});

test('vehicle autofill persists extracted specifications with the vehicle', () => {
  const form = read('src/app/admin/vehicles/_components/VehicleForm.tsx');
  const api = read('src/app/api/admin/vehicles/route.ts');
  assert.match(form, /draft\.specs/);
  assert.match(form, /Additional specifications \(JSON\)/);
  assert.match(api, /'specs'/);
});
