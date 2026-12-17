import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyReport, validateIdentifiers,
  validateInspectorIdDfa, validateInspectorIdRegex,
  validateViolationCodeDfa, validateViolationCodeRegex,
} from '../server/validation.js';

const identifiers = [
  {
    field: 'inspector ID',
    dfa: validateInspectorIdDfa,
    regex: validateInspectorIdRegex,
    accepted: ['INSAB1234', 'INSZX0000', 'INSAA9999'],
    rejected: ['INSAB123', 'insAB1234', 'INSA12345', 'INSAB12345', 'INS-AB1234'],
  },
  {
    field: 'violation code',
    dfa: validateViolationCodeDfa,
    regex: validateViolationCodeRegex,
    accepted: ['V01-CRITICAL', 'V99-ADVISORY_NOTE', 'V00-PASSED'],
    rejected: ['V1-CRITICAL', 'V01-critical', 'V01-', 'X01-MAJOR', 'V010-MAJOR'],
  },
];

for (const { field, dfa, regex, accepted, rejected } of identifiers) {
  for (const value of [...accepted, ...rejected]) {
    const valid = accepted.includes(value);
    test(`DFA and regex ${valid ? 'accept' : 'reject'} ${field} ${value}`, () => {
      assert.equal(dfa(value), valid);
      assert.equal(regex(value), valid);
    });
  }
}

test('validation reports both malformed fields in one response', () => {
  const result = validateIdentifiers('INSAB123', 'V01-');
  assert.equal(result.valid, false);
  assert.equal(result.agreement, true);
  assert.match(result.message, /inspector ID/i);
  assert.match(result.message, /violation code/i);
});

for (const [inspector, code] of [
  ['INSAB123²', 'V01-MAJOR'], ['INSAB１２３４', 'V01-MAJOR'],
  ['INSAB1234', 'V٠١-MAJOR'], ['INSAB1234', 'V01-X²'],
]) {
  test(`both validators reject non-ASCII digits in ${inspector} / ${code}`, () => {
    const result = validateIdentifiers(inspector, code);
    assert.equal(result.agreement, true);
    assert.equal(result.valid, false);
    assert.ok(result.errors.length);
    assert.doesNotMatch(result.message, /accepted/i);
  });
}

const categories = ['Critical', 'Major', 'Minor', 'Advisory', 'Passed'];
for (const [index, category] of categories.entries()) {
  const code = `V0${index + 1}-${category.toUpperCase()}`;
  test(`${code} maps to ${category} with priority ${index + 1}`, () => {
    const result = classifyReport(code, 'Routine inspection note');
    assert.equal(result.category, category);
    assert.equal(result.priority, index + 1);
  });
}

test('a valid code format alone cannot authorize an unknown category', () => {
  assert.equal(validateIdentifiers('INSAB1234', 'V77-UNKNOWN').valid, true);
  const result = classifyReport('V77-UNKNOWN', 'Critical issue');
  assert.equal(result.mapped, false);
  assert.equal(result.category, null);
  assert.match(result.reason, /not mapped/i);
});

test('critical observations take precedence over major and advisory findings', () => {
  const result = classifyReport('V04-ADVISORY', 'Expired food and critical contamination.');
  assert.equal(result.category, 'Critical');
  assert.ok(result.matched.includes('Critical'));
  assert.ok(result.matched.includes('Major'));
});

for (const [description, expected] of [
  ['Contamination detected', 'Critical'],
  ['Water contaminated with bacteria', 'Critical'],
  ['Food poisoning', 'Critical'],
  ['Cross-contamination in prep area', 'Major'],
  ['Cross contamination detected', 'Major'],
  ['Refrigeration failure', 'Major'],
  ['Uncontaminated', 'Passed'],
  ['No contamination detected', 'Passed'],
  ['No evidence of contamination', 'Passed'],
  ['Cross-contamination and sewage spill', 'Critical'],
]) {
  test(`description “${description}” yields ${expected}`, () => {
    assert.equal(classifyReport('V05-PASSED', description).category, expected);
  });
}
