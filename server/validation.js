export const categories = ['Critical', 'Major', 'Minor', 'Advisory', 'Passed'];
export const spec = {
  inspector_id: 'INS[A-Z]{2}[0-9]{4}',
  violation_code: 'V[0-9]{2}-[A-Z][A-Z0-9_]*',
  categories,
  priority_order: categories,
};
const inspectorPattern = new RegExp('^' + spec.inspector_id + '$');
const violationPattern = new RegExp('^' + spec.violation_code + '$');
export const validateInspectorIdRegex = value => typeof value === 'string' && inspectorPattern.test(value);
export const validateViolationCodeRegex = value => typeof value === 'string' && violationPattern.test(value);

// Each array index represents the current DFA state. Missing transitions reject.
const inspectorStates = [
  { I: 1 }, { N: 2 }, { S: 3 }, { letter: 4 }, { letter: 5 },
  { digit: 6 }, { digit: 7 }, { digit: 8 }, { digit: 9 }, {},
];
const violationStates = [
  { V: 1 }, { digit: 2 }, { digit: 3 }, { '-': 4 }, { letter: 5 },
  { letter: 6, digit: 6, _: 6 }, { letter: 6, digit: 6, _: 6 },
];

function runDfa(value, states, accepting) {
  if (typeof value !== 'string') return false;
  let state = 0;
  for (const ch of value) {
    const symbol = ch >= 'A' && ch <= 'Z' ? 'letter' : ch >= '0' && ch <= '9' ? 'digit' : ch;
    state = states[state][ch] ?? states[state][symbol];
    if (state === undefined) return false;
  }
  return accepting.includes(state);
}

export const validateInspectorIdDfa = value => runDfa(value, inspectorStates, [9]);
export const validateViolationCodeDfa = value => runDfa(value, violationStates, [5, 6]);

export function validateIdentifiers(inspector, code) {
  const dfa = { inspector_id: validateInspectorIdDfa(inspector), violation_code: validateViolationCodeDfa(code) };
  const regex = { inspector_id: validateInspectorIdRegex(inspector), violation_code: validateViolationCodeRegex(code) };
  const agreement = dfa.inspector_id === regex.inspector_id && dfa.violation_code === regex.violation_code;
  const errors = [];
  if (!dfa.inspector_id || !regex.inspector_id)
    errors.push('Inspector ID must match INS + two uppercase letters + four digits (example: INSAB1234).');
  if (!dfa.violation_code || !regex.violation_code)
    errors.push('Violation code must match V + two digits + hyphen + uppercase category token (example: V01-CRITICAL).');
  return {
    valid: !errors.length, dfa, regex, agreement, errors,
    message: errors.join(' ') || 'Identifiers accepted by DFA and regex.',
  };
}

const patterns = {
  Critical: /\b(critical|poison(?:ed|ing)?|(?<!cross[- ])(?<!no )(?<!no evidence of )contaminat(?:e[ds]?|ing|ion|ants?)|allergens?|sewage|pest infestation|raw meat|temperature abuse)\b/i,
  Major: /\b(major|expired|cross[- ]contaminat(?:e[ds]?|ing|ion|ants?)|unclean|refrigerat(?:ion|ors?)|hygiene|unsafe)\b/i,
  Minor: /\b(minor|label|storage|cleaning|documentation gap)\b/i,
  Advisory: /\b(advisory|recommend(?:ed|ations?|s)?|training|guidance|observation)\b/i,
  Passed: /\b(passed|pass|compliant|no violation|satisfactory|clear)\b/i,
};

export function classifyReport(code, description) {
  const token = code?.split('-').slice(1).join('-') || '[missing]';
  const mapped = categories.find(name => name.toUpperCase() === token);
  if (!mapped) return {
    mapped: false, category: null, priority: null, matched: [],
    reason: 'Violation token ' + token + ' is not mapped to one of the five supported categories.',
  };
  const matched = categories.filter(name => name === mapped || patterns[name].test(description));
  const category = matched[0];
  const rule = category === mapped ? 'Mapped violation token ' + token
    : 'Description matched ' + category.toLowerCase() + ' classification pattern';
  return {
    category, priority: categories.indexOf(category) + 1, matched, mapped: true,
    reason: rule + '. Priority order: ' + categories.join(' > ') + '.',
  };
}
