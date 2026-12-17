// A side-by-side Stremio Enhanced installation cannot assume it inherited
// another application's private subtitle preference. This pure guard performs
// no reads, writes or player actions.
const emptyDigest = 'e3b0c44298fc1c149afbf4c8996fb924' +
  '27ae41e4649b934ca495991b7852b855';
const periodicPlaceholder = (value) => {
  let width = 1;
  while (width <= 32) {
    let periodic = true;
    let index = width;
    while (index < value.length) {
      if (value[index] !== value[index % width]) {
        periodic = false;
        break;
      }
      index += 1;
    }
    if (periodic) return true;
    width *= 2;
  }
  return false;
};
const validDigest = (value) => {
  if (typeof value !== 'string' || value.length !== 64) return false;
  let distinct = false;
  let index = 0;
  while (index < value.length) {
    const character = value[index];
    if (!((character >= '0' && character <= '9') ||
        (character >= 'a' && character <= 'f'))) return false;
    if (character !== value[0]) distinct = true;
    index += 1;
  }
  return distinct && value !== emptyDigest && !periodicPlaceholder(value);
};
const validKind = (value) =>
  value === 'same-installation-setting' || value === 'explicit-local-choice';
const validSurface = (value) =>
  value === 'first-run' || value === 'subtitle-settings';
const own = (value, key) => hasOwnIntrinsic(value || {}, key);
// Capture the platform primitive once. Later same-realm replacement must not
// become an authority-bearing clone implementation during verification.
const structuredCloneIntrinsic = typeof globalThis.structuredClone === 'function'
  ? globalThis.structuredClone.bind(globalThis) : null;
// Snapshot all reflection and record-construction primitives used by this
// authority boundary. Later same-realm replacement must not redefine what was
// inspected, what was copied or whether the returned record is frozen.
const hasOwnIntrinsic = Object.hasOwn.bind(Object);
const getPrototypeOfIntrinsic = Object.getPrototypeOf.bind(Object);
const getOwnPropertyDescriptorsIntrinsic =
  Object.getOwnPropertyDescriptors.bind(Object);
const ownKeysIntrinsic = Reflect.ownKeys.bind(Reflect);
const definePropertyIntrinsic = Object.defineProperty.bind(Object);
const freezeIntrinsic = Object.freeze.bind(Object);
const isSafeIntegerIntrinsic = Number.isSafeInteger.bind(Number);
const trimIntrinsic = Function.prototype.call.bind(String.prototype.trim);
const toLowerCaseIntrinsic =
  Function.prototype.call.bind(String.prototype.toLowerCase);
const replaceAllIntrinsic =
  Function.prototype.call.bind(String.prototype.replaceAll);
const arrayEveryIntrinsic = Function.prototype.call.bind(Array.prototype.every);
const arrayIncludesIntrinsic = Function.prototype.call.bind(Array.prototype.includes);
const arraySomeIntrinsic = Function.prototype.call.bind(Array.prototype.some);
const arrayIsArrayIntrinsic = Array.isArray.bind(Array);
const setAddIntrinsic = Function.prototype.call.bind(Set.prototype.add);
const setDeleteIntrinsic = Function.prototype.call.bind(Set.prototype.delete);
const setHasIntrinsic = Function.prototype.call.bind(Set.prototype.has);
const SetIntrinsic = Set;
const plainObjectPrototype = Object.prototype;
const preferenceKeys = ['enabled', 'language', 'source'];
const evidenceKeys = [
  'schemaVersion', 'kind', 'installationDigest', 'preferenceRevision',
  'surface', 'choice', 'binding',
];
const bindingKeys = ['sessionEnabled', 'sessionLanguage', 'globalLanguage', 'sessionSource'];
const provenanceRequestKeys = [
  'sessionPreference', 'globalLanguage', 'preferenceRevision',
  'preferenceProvenance', 'activeInstallationDigest',
];

const snapshotLimits = freezeIntrinsic({
  maxDepth: 4,
  maxRecords: 32,
  maxKeysPerRecord: 16,
});

const closedPlainDataClone = (value) => {
  try {
    if (!structuredCloneIntrinsic) return null;
    const visited = new SetIntrinsic();
    const active = new SetIntrinsic();
    let recordCount = 0;
    const inspect = (candidate, depth = 0) => {
      if (candidate == null || arrayIncludesIntrinsic(['string', 'number', 'boolean', 'undefined'], typeof candidate)) {
        return true;
      }
      if (typeof candidate !== 'object' || arrayIsArrayIntrinsic(candidate) ||
          depth > snapshotLimits.maxDepth || setHasIntrinsic(active, candidate)) return false;
      if (setHasIntrinsic(visited, candidate)) return true;
      setAddIntrinsic(visited, candidate);
      setAddIntrinsic(active, candidate);
      recordCount += 1;
      if (recordCount > snapshotLimits.maxRecords) return false;
      const prototype = getPrototypeOfIntrinsic(candidate);
      if (prototype !== plainObjectPrototype && prototype !== null) return false;
      const candidateKeys = ownKeysIntrinsic(candidate);
      if (candidateKeys.length > snapshotLimits.maxKeysPerRecord) return false;
      const descriptors = getOwnPropertyDescriptorsIntrinsic(candidate);
      const keys = ownKeysIntrinsic(descriptors);
      if (keys.length !== candidateKeys.length || !arrayEveryIntrinsic(keys, (key) =>
        typeof key === 'string' && descriptors[key].enumerable &&
        own(descriptors[key], 'value') &&
        inspect(descriptors[key].value, depth + 1))) return false;
      setDeleteIntrinsic(active, candidate);
      return true;
    };
    if (!inspect(value)) return null;
    // Structured clone rejects Proxy values even when their reflection traps
    // impersonate a plain record. The bounded descriptor walk above rejects
    // accessors and cyclic authority graphs before cloning can evaluate them.
    return structuredCloneIntrinsic(value);
  } catch {
    return null;
  }
};

export const snapshotPreferenceDataRecord = (
  value,
  allowedKeys = undefined,
  requiredKeys = undefined,
) => {
  try {
    if (!value || typeof value !== 'object' || arrayIsArrayIntrinsic(value)) return null;
    const detached = closedPlainDataClone(value);
    if (!detached) return null;
    const prototype = getPrototypeOfIntrinsic(detached);
    if (prototype !== plainObjectPrototype && prototype !== null) return null;
    const descriptors = getOwnPropertyDescriptorsIntrinsic(detached);
    const keys = ownKeysIntrinsic(descriptors);
    if (arraySomeIntrinsic(keys, (key) => typeof key !== 'string' ||
        (allowedKeys && !arrayIncludesIntrinsic(allowedKeys, key)) ||
        !descriptors[key].enumerable || !own(descriptors[key], 'value'))) return null;
    if (requiredKeys && (keys.length !== requiredKeys.length ||
        arraySomeIntrinsic(requiredKeys, (key) => !arrayIncludesIntrinsic(keys, key)))) return null;
    const record = {};
    let index = 0;
    while (index < keys.length) {
      const key = keys[index];
      definePropertyIntrinsic(record, key, {
        configurable: false,
        enumerable: true,
        value: descriptors[key].value,
        writable: false,
      });
      index += 1;
    }
    return freezeIntrinsic(record);
  } catch {
    return null;
  }
};
const dataRecord = snapshotPreferenceDataRecord;
const text = (value) => {
  if (typeof value !== 'string') return null;
  const trimmed = trimIntrinsic(value);
  return trimmed
    ? replaceAllIntrinsic(toLowerCaseIntrinsic(trimmed), '_', '-')
    : null;
};
const source = (value) => arrayIncludesIntrinsic(['embedded', 'external'], value) ? value : null;

export function subtitlePreferenceSnapshot(value) {
  if (value == null) return freezeIntrinsic({});
  const preference = dataRecord(value, preferenceKeys);
  if (!preference) return null;
  if (own(preference, 'enabled') && preference.enabled !== null &&
      typeof preference.enabled !== 'boolean') return null;
  if (own(preference, 'language') && preference.language !== null &&
      text(preference.language) == null) return null;
  if (own(preference, 'source') && preference.source !== null &&
      source(preference.source) == null) return null;
  return preference;
}

const bindingFromPreference = (sessionPreference, globalLanguage) => freezeIntrinsic({
  sessionEnabled: own(sessionPreference, 'enabled') ? sessionPreference.enabled : null,
  sessionLanguage: text(sessionPreference.language),
  globalLanguage: text(globalLanguage),
  sessionSource: source(sessionPreference.source),
});

export function preferenceBinding(input = {}) {
  const request = dataRecord(input);
  if (!request) return bindingFromPreference(freezeIntrinsic({}), null);
  const { sessionPreference, globalLanguage } = request;
  const preference = subtitlePreferenceSnapshot(sessionPreference);
  return bindingFromPreference(preference || freezeIntrinsic({}), globalLanguage);
}

const sameBinding = (candidate, expected) => {
  const snapshot = dataRecord(candidate, bindingKeys, bindingKeys);
  return snapshot && arrayEveryIntrinsic(bindingKeys, (key) => snapshot[key] === expected[key]);
};

export function verifySubtitlePreferenceProvenance(input = {}) {
  const request = dataRecord(input, provenanceRequestKeys);
  if (!request) return false;
  const {
    sessionPreference, globalLanguage, preferenceRevision,
    preferenceProvenance, activeInstallationDigest,
  } = request;
  const preference = subtitlePreferenceSnapshot(sessionPreference);
  if (!preference) return false;
  const expected = bindingFromPreference(preference, globalLanguage);
  // A language-only or partially hydrated preference is not proof that the
  // user enabled automatic subtitles, even when an otherwise valid local
  // receipt binds that incomplete state.
  if (expected.sessionEnabled !== true) return false;
  const evidence = dataRecord(preferenceProvenance, evidenceKeys);
  if (!evidence) return false;
  if (evidence.schemaVersion !== 1 || !validKind(evidence.kind)) return false;
  const requiredEvidenceKeys = evidence.kind === 'explicit-local-choice'
    ? ['schemaVersion', 'kind', 'installationDigest', 'preferenceRevision', 'surface', 'choice', 'binding']
    : ['schemaVersion', 'kind', 'installationDigest', 'preferenceRevision', 'binding'];
  if (ownKeysIntrinsic(evidence).length !== requiredEvidenceKeys.length ||
      arraySomeIntrinsic(requiredEvidenceKeys, (key) => !own(evidence, key))) return false;
  if (!validDigest(activeInstallationDigest) ||
      evidence.installationDigest !== activeInstallationDigest) return false;
  if (!isSafeIntegerIntrinsic(preferenceRevision) || preferenceRevision < 1 ||
      evidence.preferenceRevision !== preferenceRevision) return false;
  if (!sameBinding(evidence.binding, expected)) return false;
  if (evidence.kind === 'explicit-local-choice') {
    if (!validSurface(evidence.surface) || evidence.choice !== 'enabled') return false;
  } else if (own(evidence, 'surface') || own(evidence, 'choice')) {
    return false;
  }
  return true;
}

export function needsSubtitlePreferenceChoice(input = {}) {
  const request = dataRecord(input, provenanceRequestKeys);
  if (!request) return true;
  const {
    sessionPreference, globalLanguage, preferenceRevision,
    preferenceProvenance, activeInstallationDigest,
  } = request;
  const preference = subtitlePreferenceSnapshot(sessionPreference);
  if (!preference) return globalLanguage != null;
  // Explicit Off is authoritative. An enabled flag without proven origin
  // might be a default or a hydrated value from a separate installation.
  if (preference.enabled === false) return false;
  // No automatic track should be chosen when subtitles are disabled already.
  if (preference.enabled !== true && globalLanguage == null) return false;
  // A preferred language by itself is not proof that captions were enabled.
  return !verifySubtitlePreferenceProvenance({
    sessionPreference: preference, globalLanguage, preferenceRevision,
    preferenceProvenance, activeInstallationDigest,
  });
}


