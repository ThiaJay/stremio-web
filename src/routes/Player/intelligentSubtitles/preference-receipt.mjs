import {
  preferenceBinding,
  snapshotPreferenceDataRecord as dataRecord,
  subtitlePreferenceSnapshot,
  verifySubtitlePreferenceProvenance,
} from './preference-provenance.mjs';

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
const validSurface = (value) =>
  value === 'first-run' || value === 'subtitle-settings';
// Receipt issuance and promotion are authority boundaries too. Capture the
// reflection/freeze primitives once so later same-realm replacement cannot
// forge the returned receipt or redefine which stored keys were inspected.
const freezeIntrinsic = Object.freeze.bind(Object);
const getOwnPropertyDescriptorsIntrinsic =
  Object.getOwnPropertyDescriptors.bind(Object);
const ownKeysIntrinsic = Reflect.ownKeys.bind(Reflect);
const isSafeIntegerIntrinsic = Number.isSafeInteger.bind(Number);
const arrayEveryIntrinsic = Function.call.bind(Array.prototype.every);
const arrayFilterIntrinsic = Function.call.bind(Array.prototype.filter);
const revision = (value) => isSafeIntegerIntrinsic(value) && value > 0;
const bindingKeys = ['sessionEnabled', 'sessionLanguage', 'globalLanguage', 'sessionSource'];
const issueRequestKeys = [
  'activeInstallationDigest', 'preferenceRevision', 'sessionPreference',
  'globalLanguage', 'localChoiceEvent',
];
const promotionRequestKeys = [
  'activeInstallationDigest', 'preferenceRevision', 'sessionPreference',
  'globalLanguage', 'storedReceipt', 'storageReadback',
];
const sameBinding = (left, right) => {
  const leftRecord = dataRecord(left, bindingKeys);
  const rightRecord = dataRecord(right, bindingKeys);
  return leftRecord && rightRecord &&
    arrayEveryIntrinsic(bindingKeys, (key) => leftRecord[key] === rightRecord[key]);
};
const freezeReceipt = (receipt) => freezeIntrinsic({
  ...receipt,
  binding: freezeIntrinsic({ ...receipt.binding }),
});

// The caller must invoke this only from the real local control event. This
// function validates and binds that event; it does not infer a choice from
// hydrated account state, a language or an enabled flag.
export function issueExplicitLocalChoiceReceipt(input = {}) {
  const request = dataRecord(input, issueRequestKeys);
  if (!request) return null;
  const {
    activeInstallationDigest, preferenceRevision, sessionPreference,
    globalLanguage, localChoiceEvent,
  } = request;
  const preference = subtitlePreferenceSnapshot(sessionPreference);
  const choiceEvent = dataRecord(localChoiceEvent, [
    'installationDigest', 'preferenceRevision', 'surface', 'choice',
  ]);
  if (!validDigest(activeInstallationDigest) ||
      !revision(preferenceRevision)) return null;
  if (!preference || !choiceEvent) return null;
  const binding = preferenceBinding({ sessionPreference: preference, globalLanguage });
  // Issuance must reject the same malformed non-null language states as
  // verification. Otherwise a malformed value can mint a null-bound receipt
  // that later matches an intentionally absent language.
  if (globalLanguage != null && binding.globalLanguage == null) return null;
  if (choiceEvent.installationDigest !== activeInstallationDigest ||
      choiceEvent.preferenceRevision !== preferenceRevision ||
      !validSurface(choiceEvent.surface) || choiceEvent.choice !== 'enabled' ||
      preference.enabled !== true) return null;
  return freezeReceipt({
    schemaVersion: 1,
    kind: 'explicit-local-choice',
    installationDigest: activeInstallationDigest,
    preferenceRevision,
    surface: choiceEvent.surface,
    choice: 'enabled',
    binding,
  });
}

// Promotion proves only that the exact currently revised receipt was read back
// from installation-local storage. It does not prove UI or device acceptance.
export function promoteStoredPreferenceReceipt(input = {}) {
  const request = dataRecord(input, promotionRequestKeys);
  if (!request) return null;
  const {
    activeInstallationDigest, preferenceRevision, sessionPreference,
    globalLanguage, storedReceipt, storageReadback,
  } = request;
  const preference = subtitlePreferenceSnapshot(sessionPreference);
  let storedOwnKeys = [];
  try {
    storedOwnKeys = storedReceipt && typeof storedReceipt === 'object'
      ? arrayFilterIntrinsic(
        ownKeysIntrinsic(getOwnPropertyDescriptorsIntrinsic(storedReceipt)),
        (key) => typeof key === 'string',
      )
      : [];
  } catch {
    return null;
  }
  const storedKindRecord = dataRecord(storedReceipt, storedOwnKeys);
  if (!preference || !revision(preferenceRevision) || !storedKindRecord) return null;
  const storedKeys = storedKindRecord.kind === 'explicit-local-choice'
    ? ['schemaVersion', 'kind', 'installationDigest', 'preferenceRevision', 'surface', 'choice', 'binding']
    : ['schemaVersion', 'kind', 'installationDigest', 'preferenceRevision', 'binding'];
  const stored = dataRecord(storedReceipt, storedKeys);
  const readback = dataRecord(storageReadback, [
    'scope', 'installationDigest', 'preferenceRevision', 'binding',
  ]);
  if (!stored || !readback) return null;
  if (!verifySubtitlePreferenceProvenance({
    activeInstallationDigest, sessionPreference: preference, globalLanguage,
    preferenceRevision,
    preferenceProvenance: stored,
  })) return null;
  if (readback.scope !== 'installation-local' ||
      readback.installationDigest !== activeInstallationDigest ||
      readback.preferenceRevision !== preferenceRevision ||
      !sameBinding(readback.binding, stored.binding)) return null;
  return freezeReceipt({
    schemaVersion: 1,
    kind: 'same-installation-setting',
    installationDigest: activeInstallationDigest,
    preferenceRevision,
    binding: stored.binding,
  });
}


