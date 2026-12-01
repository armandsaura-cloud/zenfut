/**
 * The small part of the runner's state.json that must survive from one daily run to the next (the runner has no memory of its
 * own between CI machines). It travels inside the signed package as `data/runner_state.json`, so it is covered by the manifest
 * signature and always matches the data it describes. Everything else of state.json (current version, previous, base bundle)
 * is rebuilt from the manifest by unpack.cjs.
 */
const RUNNER_STATE_PATH = 'data/runner_state.json';
const TEXT_FIELDS = ['configId', 'gameVersionSeen', 'standardSeen', 'fatalSeen', 'objectivesSeen', 'sourcesSeen'];
const NUMBER_FIELDS = ['fatalSquadsVersion'];
const MAX_TEXT = 4000;

/** The persisted fields of a state.json object (missing ones become null). */
function extractRunnerState(saved) {
  const out = {};
  for (const key of TEXT_FIELDS) out[key] = typeof saved?.[key] === 'string' ? saved[key] : null;
  for (const key of NUMBER_FIELDS) out[key] = Number.isInteger(saved?.[key]) ? saved[key] : null;
  return out;
}

/** Validates a runner_state.json read from a package: exactly the known fields, right types. Throws otherwise. */
function parseRunnerState(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('runner_state.json no es JSON');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('runner_state.json no válido');
  const known = new Set([...TEXT_FIELDS, ...NUMBER_FIELDS]);
  if (Object.keys(raw).some((k) => !known.has(k))) throw new Error('runner_state.json con campos desconocidos');
  for (const key of TEXT_FIELDS) {
    if (raw[key] != null && (typeof raw[key] !== 'string' || raw[key].length > MAX_TEXT)) throw new Error(`runner_state.json: ${key} no válido`);
  }
  for (const key of NUMBER_FIELDS) {
    if (raw[key] != null && !Number.isInteger(raw[key])) throw new Error(`runner_state.json: ${key} no válido`);
  }
  return extractRunnerState(raw);
}

module.exports = { RUNNER_STATE_PATH, extractRunnerState, parseRunnerState };
