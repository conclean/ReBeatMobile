// Run: node tests/model.test.cjs (Node 18+). No packages required.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const context = {};
vm.runInNewContext(fs.readFileSync(path.join(root, 'src/data.js'), 'utf8'), context);
new vm.Script(fs.readFileSync(path.join(root, 'src/app.js'), 'utf8'));
const R = context.Rebeat;
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('PASS', name); }
const plan = changes => Object.assign(R.clone(R.defaults.plan), changes);
test('default plan valid', () => assert.equal(R.validPlan(plan({})), ''));
test('sessions limits', () => { for (const n of [0,6,1.5]) assert.ok(R.validPlan(plan({sessions:n}))); for (const n of [1,5]) assert.equal(R.validPlan(plan({sessions:n})), ''); });
test('sets per session 1-8', () => { for (const n of [0,-1,2.5,9]) assert.ok(R.validPlan(plan({sets:n}))); for (const n of [1,8]) assert.equal(R.validPlan(plan({sets:n})), ''); });
test('date order', () => assert.ok(R.validPlan(plan({end:'2020-01-01'}))));
test('invalid calendar date', () => assert.ok(R.validPlan(plan({start:'2026-02-30'}))));
test('at least one weekday', () => assert.ok(R.validPlan(plan({days:[]}))));
test('Monday calendar start', () => assert.equal(R.calendar(2026,9)[0].date, '2026-09-28'));
test('leap day', () => assert.ok(R.calendar(2028,1).some(d => d.date==='2028-02-29' && d.current)));
test('complete weeks', () => assert.equal(R.calendar(2026,10).length%7,0));
test('draft copy isolated', () => { const p=plan({}); p.days.push(6); assert.equal(R.defaults.plan.days.length,4); });
test('empty records by default', () => {
  assert.equal(Object.keys(R.defaults.records).length, 0);
  assert.equal(R.result(R.defaults.records, R.todayIso()).status, 'empty');
  assert.equal(R.hasAnyComplete(R.defaults.records), false);
  assert.equal(R.monthProgress(R.defaults.records, 2026, 9), null);
});
test('record helpers', () => {
  const records = {
    '2026-10-26': { status: 'complete', values: [[1,1,1],[1,1,1],[1,1,1]], progress: 90 },
    '2026-10-25': { status: 'error', completed: true },
  };
  assert.equal(R.result(records, '2026-10-26').status, 'complete');
  assert.equal(R.result(records, '2026-10-25').status, 'error');
  assert.equal(R.result(records, '2026-10-27').status, 'empty');
  assert.equal(R.monthProgress(records, 2026, 9), 90);
  assert.equal(R.hasAnyComplete(records), true);
});
test('load targets', () => { assert.equal(R.targets('Light').fish,4); assert.equal(R.targets('Moderate').stages,24); assert.equal(R.targets('Extra').stages,36); });
test('only lake enabled', () => {
  assert.equal(R.isGameEnabled('lake'), true);
  assert.equal(R.isGameEnabled('kitchen'), false);
  assert.equal(R.isGameEnabled('garden'), false);
  assert.equal(R.isGameEnabled('space'), false);
});
test('play minutes empty', () => assert.equal(R.playMinutes({}, 'lake'), 0));
console.log(`${passed} model tests passed; application syntax valid.`);
