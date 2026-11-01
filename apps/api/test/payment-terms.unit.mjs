// Phase 18.1a — payment terms schedule calculator unit tests
//   node --test apps/api/test/payment-terms.unit.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import manifest from '@nusa-erp/core-manifest';

const { computePaymentSchedule } = manifest;

test('empty term lines returns full amount on invoice date', () => {
  const schedule = computePaymentSchedule({ lines: [] }, 1000000, '2026-11-01');
  assert.equal(schedule.length, 1);
  assert.equal(schedule[0].dueDate, '2026-11-01');
  assert.equal(schedule[0].amount, 1000000);
  assert.equal(schedule[0].percentage, 100);
});

test('single immediate payment (100% balance, 0 days)', () => {
  const term = {
    lines: [
      { sequence: 10, valueType: 'BALANCE', value: '100', days: 0, endOfMonth: false },
    ],
  };
  const schedule = computePaymentSchedule(term, 5000000, '2026-11-10');
  assert.equal(schedule.length, 1);
  assert.equal(schedule[0].dueDate, '2026-11-10');
  assert.equal(schedule[0].amount, 5000000);
  assert.equal(schedule[0].percentage, 100);
});

test('net 30 days', () => {
  const term = {
    lines: [
      { sequence: 10, valueType: 'BALANCE', value: '100', days: 30, endOfMonth: false },
    ],
  };
  const schedule = computePaymentSchedule(term, 2500000, '2026-05-01');
  assert.equal(schedule.length, 1);
  assert.equal(schedule[0].dueDate, '2026-05-31');
  assert.equal(schedule[0].amount, 2500000);
});

test('end of month calculation', () => {
  const term = {
    lines: [
      { sequence: 10, valueType: 'BALANCE', value: '100', days: 15, endOfMonth: true },
    ],
  };
  // 2026-02-10 + 15 days = 2026-02-25 -> end of month is 2026-02-28
  const schedule = computePaymentSchedule(term, 1000000, '2026-02-10');
  assert.equal(schedule.length, 1);
  assert.equal(schedule[0].dueDate, '2026-02-28');
});

test('split instalment: 30% advance, 70% balance with rounding integrity', () => {
  const term = {
    lines: [
      { sequence: 10, valueType: 'PERCENT', value: '30', days: 0, endOfMonth: false },
      { sequence: 20, valueType: 'BALANCE', value: '70', days: 30, endOfMonth: false },
    ],
  };
  // Odd amount: 100,000.33
  const schedule = computePaymentSchedule(term, 100000.33, '2026-01-01');
  assert.equal(schedule.length, 2);
  assert.equal(schedule[0].dueDate, '2026-01-01');
  assert.equal(schedule[0].amount, 30000.10); // 30%
  assert.equal(schedule[1].dueDate, '2026-01-31');
  assert.equal(schedule[1].amount, 70000.23); // remaining balance
  // Exact sum equals totalAmount
  const total = schedule.reduce((sum, s) => sum + s.amount, 0);
  assert.equal(Math.round(total * 100) / 100, 100000.33);
});

test('three-tier payment term: 20% DP, 30% Delivery, 50% Final (30 days)', () => {
  const term = {
    lines: [
      { sequence: 10, valueType: 'PERCENT', value: '20', days: 0, endOfMonth: false },
      { sequence: 20, valueType: 'PERCENT', value: '30', days: 14, endOfMonth: false },
      { sequence: 30, valueType: 'BALANCE', value: '50', days: 45, endOfMonth: false },
    ],
  };
  const schedule = computePaymentSchedule(term, 10000000, '2026-03-01');
  assert.equal(schedule.length, 3);
  assert.equal(schedule[0].amount, 2000000);
  assert.equal(schedule[1].amount, 3000000);
  assert.equal(schedule[2].amount, 5000000);
});
