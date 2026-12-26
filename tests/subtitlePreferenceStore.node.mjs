import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const fresh = () => import(`../src/routes/Player/intelligentSubtitles/preference-store.mjs?case=${Math.random()}`);
const validInstallationDigest = '3f9c27e4a1b86d0f5c3e7294b8a60d1f7e2c9a4b6d8f1035c7a92e4b6d8f5f10';
const otherInstallationDigest = '6d81c2f09a3e57b4c1d86f2a9e35b7c4d6a810f2c9e47b3a5d61f8c2e4b9a7c2';
const digestBytes = (value) => Uint8Array.from(
  value.match(/../g), (byte) => Number.parseInt(byte, 16),
);
const entropy = (digest = validInstallationDigest) => (length) => digestBytes(digest).slice(0, length);

function memoryStorage(seed = {}) {
  const values = new Map(Object.entries(seed));
  const operations = [];
  return {
    operations,
    getItem(key) { operations.push(['get', key]); return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { operations.push(['set', key, value]); values.set(key, value); },
    removeItem(key) { operations.push(['remove', key]); values.delete(key); },
    snapshot() { return Object.fromEntries(values); },
  };
}

const enabled = Object.freeze({ enabled: true, language: 'eng', source: 'embedded' });

test('Foundation runtime modules retain their exact reviewed Git blob identities', async () => {
  for (const [name, expected] of [
    ['preference-provenance.mjs', '822cf0aedfef70f702dcca800a2b5956c64adcb4'],
    ['preference-receipt.mjs', '28dc6a514b470bd64f07b432920b72ce8ba09662'],
  ]) {
    const content = await readFile(new URL("../src/routes/Player/intelligentSubtitles/" + name, import.meta.url));
    const actual = createHash('sha1').update(`blob ${content.byteLength}\0`).update(content).digest('hex');
    assert.equal(actual, expected);
  }
});

test('module import performs no storage or identity action', async () => {
  globalThis.localStorage = new Proxy({}, { get() { throw new Error('storage accessed on import'); } });
  await fresh();
  delete globalThis.localStorage;
});

test('top-level store requests fail closed without invoking accessors or get traps', async () => {
  const {
    ensureInstallationDigest, loadStoredPreference, recordExplicitLocalChoice,
  } = await fresh();
  for (const invoke of [
    (request) => ensureInstallationDigest(request),
    (request) => loadStoredPreference(request),
    (request) => recordExplicitLocalChoice(request),
  ]) {
    let accessorReads = 0;
    const accessorRequest = {};
    Object.defineProperty(accessorRequest, 'storage', {
      enumerable: true,
      get() { accessorReads += 1; return memoryStorage(); },
    });
    assert.doesNotThrow(() => assert.equal(invoke(accessorRequest), null));
    assert.equal(accessorReads, 0);

    let getTraps = 0;
    const getProxy = new Proxy({ storage: null }, {
      get() { getTraps += 1; throw new Error('top-level get trap must not run'); },
    });
    assert.doesNotThrow(() => assert.equal(invoke(getProxy), null));
    assert.equal(getTraps, 0);

    const ownKeysProxy = new Proxy({}, {
      ownKeys() { throw new Error('hostile top-level reflection'); },
    });
    assert.doesNotThrow(() => assert.equal(invoke(ownKeysProxy), null));
  }
});

test('top-level request reflection remains pinned after module evaluation', async () => {
  const { recordExplicitLocalChoice } = await fresh();
  const storage = memoryStorage();
  let accessorReads = 0;
  const request = {};
  Object.defineProperty(request, 'storage', {
    enumerable: true,
    get() { accessorReads += 1; throw new Error('accessor must not run'); },
  });
  const forgedDescriptors = {
    storage: { enumerable: true, value: storage },
    randomBytes: { enumerable: true, value: entropy() },
    sessionPreference: { enumerable: true, value: enabled },
    globalLanguage: { enumerable: true, value: 'eng' },
    surface: { enumerable: true, value: 'first-run' },
  };
  const forgedKeys = ['storage', 'randomBytes', 'sessionPreference', 'globalLanguage', 'surface'];
  const originalDescriptors = Object.getOwnPropertyDescriptors;
  const originalOwnKeys = Reflect.ownKeys;
  let replacementCalls = 0;
  Object.getOwnPropertyDescriptors = (value) => {
    if (value === request) {
      replacementCalls += 1;
      return forgedDescriptors;
    }
    return originalDescriptors(value);
  };
  Reflect.ownKeys = (value) => {
    if (value === forgedDescriptors) {
      replacementCalls += 1;
      return forgedKeys;
    }
    return originalOwnKeys(value);
  };
  try {
    assert.equal(recordExplicitLocalChoice(request), null);
  } finally {
    Object.getOwnPropertyDescriptors = originalDescriptors;
    Reflect.ownKeys = originalOwnKeys;
  }
  assert.equal(accessorReads, 0);
  assert.equal(replacementCalls, 0);
  assert.deepEqual(storage.snapshot(), {});
});

test('hydrated enabled state cannot create consent without a trusted UI surface', async () => {
  const { recordExplicitLocalChoice } = await fresh();
  const storage = memoryStorage();
  assert.equal(recordExplicitLocalChoice({ storage, randomBytes: entropy(), sessionPreference: enabled }), null);
  assert.deepEqual(storage.snapshot(), {});
});

test('explicit first-run choice writes, reads back and promotes exact local evidence', async () => {
  const { recordExplicitLocalChoice, loadStoredPreference, PREFERENCE_REVISION_KEY } = await fresh();
  const storage = memoryStorage();
  const promoted = recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled, globalLanguage: 'ENG', surface: 'first-run',
  });
  assert.equal(promoted.kind, 'same-installation-setting');
  assert.equal(promoted.installationDigest, validInstallationDigest);
  assert.equal(promoted.preferenceRevision, 1);
  assert.equal(storage.snapshot()[PREFERENCE_REVISION_KEY], '1');
  assert.deepEqual(loadStoredPreference({ storage, sessionPreference: enabled, globalLanguage: 'eng' }), promoted);
});

test('malformed non-null global language cannot mint transferable authority', async () => {
  const { recordExplicitLocalChoice } = await fresh();
  for (const globalLanguage of [42, true, {}, '   ']) {
    const storage = memoryStorage();
    assert.equal(recordExplicitLocalChoice({
      storage, randomBytes: entropy(), sessionPreference: enabled,
      globalLanguage, surface: 'first-run',
    }), null);
    assert.deepEqual(storage.snapshot(), {});
  }
});

test('installation digest encoding ignores post-import primitive replacement', async () => {
  const { ensureInstallationDigest } = await fresh();
  const storage = memoryStorage();
  const originals = {
    join: Array.prototype.join,
    toString: Number.prototype.toString,
    padStart: String.prototype.padStart,
  };
  let replacementCalls = 0;
  Array.prototype.join = () => { replacementCalls += 1; return 'b'.repeat(64); };
  Number.prototype.toString = () => { replacementCalls += 1; return 'aa'; };
  String.prototype.padStart = () => { replacementCalls += 1; return 'cc'; };
  let digest;
  try {
    digest = ensureInstallationDigest({ storage, randomBytes: entropy() });
  } finally {
    Array.prototype.join = originals.join;
    Number.prototype.toString = originals.toString;
    String.prototype.padStart = originals.padStart;
  }
  assert.equal(replacementCalls, 0);
  assert.equal(digest, validInstallationDigest);
});

test('installation digest bytes ignore post-import typed-array replacement', async () => {
  const { ensureInstallationDigest, INSTALLATION_DIGEST_KEY } = await fresh();
  const storage = memoryStorage();
  const NativeUint8Array = globalThis.Uint8Array;
  const originalIterator = NativeUint8Array.prototype[Symbol.iterator];
  const intendedBytes = digestBytes(validInstallationDigest);
  const forgedBytes = Array.from(digestBytes(otherInstallationDigest));
  let replacementCalls = 0;
  const ReplacementUint8Array = function ReplacementUint8Array() {
    replacementCalls += 1;
    throw new Error('post-import Uint8Array replacement must not run');
  };
  NativeUint8Array.prototype[Symbol.iterator] = function* forgedIterator() {
    replacementCalls += 1;
    for (let index = 0; index < forgedBytes.length; index += 1) {
      yield forgedBytes[index];
    }
  };
  globalThis.Uint8Array = ReplacementUint8Array;
  let digest;
  try {
    digest = ensureInstallationDigest({ storage, randomBytes: () => intendedBytes });
  } finally {
    globalThis.Uint8Array = NativeUint8Array;
    NativeUint8Array.prototype[Symbol.iterator] = originalIterator;
  }
  assert.equal(replacementCalls, 0);
  assert.equal(digest, validInstallationDigest);
  assert.equal(storage.snapshot()[INSTALLATION_DIGEST_KEY], validInstallationDigest);
});

test('load rejects a missing or mismatched current revision marker', async () => {
  const {
    recordExplicitLocalChoice, loadStoredPreference, PREFERENCE_REVISION_KEY,
  } = await fresh();
  const storage = memoryStorage();
  assert.ok(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'first-run',
  }));
  storage.setItem(PREFERENCE_REVISION_KEY, '2');
  assert.equal(loadStoredPreference({
    storage, sessionPreference: enabled, globalLanguage: 'eng',
  }), null);
  storage.removeItem(PREFERENCE_REVISION_KEY);
  assert.equal(loadStoredPreference({
    storage, sessionPreference: enabled, globalLanguage: 'eng',
  }), null);
});

test('load promotion requires stable exact digest and receipt readback', async () => {
  const {
    recordExplicitLocalChoice, loadStoredPreference,
    INSTALLATION_DIGEST_KEY, PREFERENCE_RECEIPT_KEY, PREFERENCE_REVISION_KEY,
  } = await fresh();
  const accepted = memoryStorage();
  recordExplicitLocalChoice({
    storage: accepted, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'first-run',
  });
  const seed = accepted.snapshot();
  const driftingStorage = (driftKey, replacement) => {
    let driftReads = 0;
    return {
      getItem(key) {
        if (key === driftKey && ++driftReads > 1) return replacement;
        return Object.hasOwn(seed, key) ? seed[key] : null;
      },
      setItem() { throw new Error('read-only test storage'); },
      removeItem() { throw new Error('read-only test storage'); },
    };
  };
  assert.equal(loadStoredPreference({
    storage: driftingStorage(INSTALLATION_DIGEST_KEY, otherInstallationDigest),
    sessionPreference: enabled, globalLanguage: 'eng',
  }), null);
  assert.equal(loadStoredPreference({
    storage: driftingStorage(PREFERENCE_RECEIPT_KEY, `${seed[PREFERENCE_RECEIPT_KEY]} `),
    sessionPreference: enabled, globalLanguage: 'eng',
  }), null);
  assert.equal(loadStoredPreference({
    storage: driftingStorage(PREFERENCE_REVISION_KEY, '2'),
    sessionPreference: enabled, globalLanguage: 'eng',
  }), null);

  const lateSeed = { ...seed };
  let receiptReads = 0;
  const lateRevisionDrift = {
    getItem(key) {
      const value = Object.hasOwn(lateSeed, key) ? lateSeed[key] : null;
      if (key === PREFERENCE_RECEIPT_KEY && ++receiptReads === 2) {
        lateSeed[PREFERENCE_REVISION_KEY] = '2';
      }
      return value;
    },
    setItem() { throw new Error('read-only test storage'); },
    removeItem() { throw new Error('read-only test storage'); },
  };
  assert.equal(loadStoredPreference({
    storage: lateRevisionDrift,
    sessionPreference: enabled, globalLanguage: 'eng',
  }), null);
  assert.equal(lateSeed[PREFERENCE_REVISION_KEY], '2');
});

test('settings choice reuses identity and increments the bounded revision', async () => {
  const { recordExplicitLocalChoice } = await fresh();
  const storage = memoryStorage();
  const first = recordExplicitLocalChoice({
    storage, randomBytes: entropy(otherInstallationDigest), sessionPreference: enabled, surface: 'first-run',
  });
  const second = recordExplicitLocalChoice({
    storage, randomBytes: () => { throw new Error('must reuse identity'); },
    sessionPreference: enabled, surface: 'subtitle-settings',
  });
  assert.equal(first.installationDigest, otherInstallationDigest);
  assert.equal(second.installationDigest, first.installationDigest);
  assert.equal(second.preferenceRevision, 2);
});

test('revision marker serialization ignores post-import String replacement', async () => {
  const {
    recordExplicitLocalChoice, loadStoredPreference,
    PREFERENCE_RECEIPT_KEY, PREFERENCE_REVISION_KEY,
  } = await fresh();
  const storage = memoryStorage();
  assert.ok(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'first-run',
  }));

  const NativeString = globalThis.String;
  let replacementCalls = 0;
  let promoted;
  globalThis.String = () => {
    replacementCalls += 1;
    return '1';
  };
  try {
    promoted = recordExplicitLocalChoice({
      storage, sessionPreference: enabled,
      globalLanguage: 'eng', surface: 'subtitle-settings',
    });
  } finally {
    globalThis.String = NativeString;
  }

  assert.equal(replacementCalls, 0);
  assert.equal(promoted.preferenceRevision, 2);
  assert.equal(storage.snapshot()[PREFERENCE_REVISION_KEY], '2');
  assert.equal(
    JSON.parse(storage.snapshot()[PREFERENCE_RECEIPT_KEY]).receipt.preferenceRevision,
    2,
  );
  assert.deepEqual(
    loadStoredPreference({ storage, sessionPreference: enabled, globalLanguage: 'eng' }),
    promoted,
  );
});

test('receipt serialization ignores post-import JSON.stringify replacement', async () => {
  const {
    recordExplicitLocalChoice, loadStoredPreference,
    INSTALLATION_DIGEST_KEY, PREFERENCE_RECEIPT_KEY, PREFERENCE_REVISION_KEY,
  } = await fresh();
  const storage = memoryStorage();
  const nativeStringify = JSON.stringify;
  let replacementCalls = 0;
  let promoted;
  JSON.stringify = () => {
    replacementCalls += 1;
    throw new Error('post-import stringify replacement must not run');
  };
  try {
    promoted = recordExplicitLocalChoice({
      storage, randomBytes: entropy(), sessionPreference: enabled,
      globalLanguage: 'eng', surface: 'first-run',
    });
  } finally {
    JSON.stringify = nativeStringify;
  }

  const durable = storage.snapshot();
  assert.equal(replacementCalls, 0);
  assert.equal(promoted.preferenceRevision, 1);
  assert.equal(durable[INSTALLATION_DIGEST_KEY], validInstallationDigest);
  assert.equal(durable[PREFERENCE_REVISION_KEY], '1');
  assert.equal(nativeStringify(JSON.parse(durable[PREFERENCE_RECEIPT_KEY])), durable[PREFERENCE_RECEIPT_KEY]);
  assert.deepEqual(
    loadStoredPreference({ storage, sessionPreference: enabled, globalLanguage: 'eng' }),
    promoted,
  );
});

test('store identity and envelope freezing ignore post-import Object.freeze replacement', async () => {
  const {
    recordExplicitLocalChoice, loadStoredPreference,
    INSTALLATION_DIGEST_KEY, PREFERENCE_RECEIPT_KEY, PREFERENCE_REVISION_KEY,
  } = await fresh();
  const storage = memoryStorage();
  const nativeFreeze = Object.freeze;
  let replacementCalls = 0;
  let promoted;
  let loaded;
  Object.freeze = () => {
    replacementCalls += 1;
    throw new Error('post-import freeze replacement must not run');
  };
  try {
    promoted = recordExplicitLocalChoice({
      storage, randomBytes: entropy(), sessionPreference: enabled,
      globalLanguage: 'eng', surface: 'first-run',
    });
    loaded = loadStoredPreference({
      storage, sessionPreference: enabled, globalLanguage: 'eng',
    });
  } finally {
    Object.freeze = nativeFreeze;
  }

  const durable = storage.snapshot();
  assert.equal(replacementCalls, 0);
  assert.equal(promoted.preferenceRevision, 1);
  assert.deepEqual(loaded, promoted);
  assert.equal(durable[INSTALLATION_DIGEST_KEY], validInstallationDigest);
  assert.equal(durable[PREFERENCE_REVISION_KEY], '1');
  assert.ok(durable[PREFERENCE_RECEIPT_KEY]);
});

test('store numeric and pattern validation ignore post-import intrinsic replacement', async () => {
  const {
    recordExplicitLocalChoice, loadStoredPreference,
    INSTALLATION_DIGEST_KEY, PREFERENCE_RECEIPT_KEY, PREFERENCE_REVISION_KEY,
  } = await fresh();
  const storage = memoryStorage();
  const stableDigestBytes = digestBytes(validInstallationDigest);
  const randomBytes = (length) => stableDigestBytes.slice(0, length);
  const nativeNumber = globalThis.Number;
  const nativeRegExpTest = RegExp.prototype.test;
  let replacementCalls = 0;
  let promoted;
  let loaded;
  const replacementNumber = () => {
    replacementCalls += 1;
    throw new Error('post-import Number replacement must not run');
  };
  replacementNumber.isSafeInteger = () => {
    replacementCalls += 1;
    throw new Error('post-import safe-integer replacement must not run');
  };
  replacementNumber.MAX_SAFE_INTEGER = 0;
  globalThis.Number = replacementNumber;
  RegExp.prototype.test = () => {
    replacementCalls += 1;
    throw new Error('post-import pattern replacement must not run');
  };
  try {
    promoted = recordExplicitLocalChoice({
      storage, randomBytes, sessionPreference: enabled,
      globalLanguage: 'eng', surface: 'first-run',
    });
    loaded = loadStoredPreference({
      storage, sessionPreference: enabled, globalLanguage: 'eng',
    });
  } finally {
    globalThis.Number = nativeNumber;
    RegExp.prototype.test = nativeRegExpTest;
  }

  const durable = storage.snapshot();
  assert.equal(replacementCalls, 0);
  assert.equal(promoted.preferenceRevision, 1);
  assert.deepEqual(loaded, promoted);
  assert.equal(durable[INSTALLATION_DIGEST_KEY], validInstallationDigest);
  assert.equal(durable[PREFERENCE_REVISION_KEY], '1');
  assert.ok(durable[PREFERENCE_RECEIPT_KEY]);
});

test('explicit Off remains authoritative and is never converted into consent', async () => {
  const { recordExplicitLocalChoice } = await fresh();
  const storage = memoryStorage();
  assert.equal(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: { enabled: false }, surface: 'first-run',
  }), null);
  assert.deepEqual(storage.snapshot(), {});
});

test('cross-installation and altered bindings fail closed on load', async () => {
  const { recordExplicitLocalChoice, loadStoredPreference, INSTALLATION_DIGEST_KEY } = await fresh();
  const storage = memoryStorage();
  recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled, globalLanguage: 'eng', surface: 'first-run',
  });
  assert.equal(loadStoredPreference({ storage, sessionPreference: { ...enabled, language: 'spa' }, globalLanguage: 'eng' }), null);
  storage.setItem(INSTALLATION_DIGEST_KEY, otherInstallationDigest);
  assert.equal(loadStoredPreference({ storage, sessionPreference: enabled, globalLanguage: 'eng' }), null);
});

test('corrupt, injected and oversized receipts are rejected without replacement', async () => {
  const {
    recordExplicitLocalChoice, INSTALLATION_DIGEST_KEY,
    PREFERENCE_RECEIPT_KEY, PREFERENCE_REVISION_KEY,
  } = await fresh();
  for (const raw of ['{', JSON.stringify({ schemaVersion: 1, scope: 'installation-local', receipt: {}, account: true }), 'x'.repeat(4097)]) {
    const seed = {
      [INSTALLATION_DIGEST_KEY]: validInstallationDigest,
      [PREFERENCE_REVISION_KEY]: '1',
      [PREFERENCE_RECEIPT_KEY]: raw,
    };
    const storage = memoryStorage(seed);
    assert.equal(recordExplicitLocalChoice({ storage, randomBytes: entropy(), sessionPreference: enabled, surface: 'first-run' }), null);
    assert.deepEqual(storage.snapshot(), seed);
  }
});

test('stored envelope exact-key checks ignore post-import Object.keys replacement', async () => {
  const {
    recordExplicitLocalChoice, loadStoredPreference, PREFERENCE_RECEIPT_KEY,
  } = await fresh();
  const storage = memoryStorage();
  assert.ok(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'first-run',
  }));
  const injected = JSON.parse(storage.snapshot()[PREFERENCE_RECEIPT_KEY]);
  injected.account = true;
  const injectedRaw = JSON.stringify(injected);
  storage.setItem(PREFERENCE_RECEIPT_KEY, injectedRaw);
  const originalKeys = Object.keys;
  let replacementCalls = 0;
  Object.keys = (value) => {
    if (value && value.account === true) {
      replacementCalls += 1;
      return ['schemaVersion', 'scope', 'receipt'];
    }
    return originalKeys(value);
  };
  try {
    assert.equal(loadStoredPreference({
      storage, sessionPreference: enabled, globalLanguage: 'eng',
    }), null);
  } finally {
    Object.keys = originalKeys;
  }
  assert.equal(replacementCalls, 0);
  assert.equal(storage.snapshot()[PREFERENCE_RECEIPT_KEY], injectedRaw);
});

test('stored envelope parsing ignores post-import JSON.parse replacement', async () => {
  const {
    recordExplicitLocalChoice, loadStoredPreference, PREFERENCE_RECEIPT_KEY,
  } = await fresh();
  const storage = memoryStorage();
  assert.ok(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'first-run',
  }));
  const validEnvelope = JSON.parse(storage.snapshot()[PREFERENCE_RECEIPT_KEY]);
  const malformedRaw = '{"malformed":true}';
  storage.setItem(PREFERENCE_RECEIPT_KEY, malformedRaw);
  const originalParse = JSON.parse;
  let replacementCalls = 0;
  JSON.parse = () => {
    replacementCalls += 1;
    return validEnvelope;
  };
  try {
    assert.equal(loadStoredPreference({
      storage, sessionPreference: enabled, globalLanguage: 'eng',
    }), null);
  } finally {
    JSON.parse = originalParse;
  }
  assert.equal(replacementCalls, 0);
  assert.equal(storage.snapshot()[PREFERENCE_RECEIPT_KEY], malformedRaw);
});

test('revision overflow fails closed without replacing stored evidence', async () => {
  const {
    recordExplicitLocalChoice, INSTALLATION_DIGEST_KEY,
    PREFERENCE_RECEIPT_KEY, PREFERENCE_REVISION_KEY,
  } = await fresh();
  const installationDigest = validInstallationDigest;
  const receipt = {
    schemaVersion: 1,
    kind: 'explicit-local-choice',
    installationDigest,
    preferenceRevision: Number.MAX_SAFE_INTEGER,
    surface: 'first-run',
    choice: 'enabled',
    binding: {
      sessionEnabled: true,
      sessionLanguage: 'eng',
      globalLanguage: null,
      sessionSource: 'embedded',
    },
  };
  const seed = {
    [INSTALLATION_DIGEST_KEY]: installationDigest,
    [PREFERENCE_REVISION_KEY]: String(Number.MAX_SAFE_INTEGER),
    [PREFERENCE_RECEIPT_KEY]: JSON.stringify({ schemaVersion: 1, scope: 'installation-local', receipt }),
  };
  const storage = memoryStorage(seed);
  assert.equal(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled, surface: 'subtitle-settings',
  }), null);
  assert.deepEqual(storage.snapshot(), seed);
});

test('receipt write refusal restores a newly created identity', async () => {
  const { recordExplicitLocalChoice, PREFERENCE_RECEIPT_KEY } = await fresh();
  const storage = memoryStorage();
  const originalSet = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === PREFERENCE_RECEIPT_KEY) throw new Error('quota');
    originalSet.call(storage, key, value);
  };
  assert.equal(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled, surface: 'first-run',
  }), null);
  assert.deepEqual(storage.snapshot(), {});
});

test('post-import array iterator replacement cannot redirect rollback writes', async () => {
  const {
    recordExplicitLocalChoice, INSTALLATION_DIGEST_KEY, PREFERENCE_RECEIPT_KEY,
  } = await fresh();
  const storage = memoryStorage({ unrelated: 'keep' });
  const bytes = digestBytes(validInstallationDigest);
  const originalSet = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === PREFERENCE_RECEIPT_KEY) throw new Error('quota');
    originalSet.call(storage, key, value);
  };
  const originalIterator = Array.prototype[Symbol.iterator];
  const iterations = new WeakMap();
  let redirectedRollbackIterations = 0;
  Array.prototype[Symbol.iterator] = function* () {
    const count = (iterations.get(this) || 0) + 1;
    iterations.set(this, count);
    if (this.length === 3 && this[0]?.[0] === INSTALLATION_DIGEST_KEY && count === 2) {
      redirectedRollbackIterations += 1;
      yield ['unrelated', null];
      return;
    }
    for (let index = 0; index < this.length; index += 1) yield this[index];
  };
  try {
    assert.equal(recordExplicitLocalChoice({
      storage,
      randomBytes: (length) => bytes.slice(0, length),
      sessionPreference: enabled,
      surface: 'first-run',
    }), null);
  } finally {
    Array.prototype[Symbol.iterator] = originalIterator;
  }
  assert.equal(redirectedRollbackIterations, 0);
  assert.deepEqual(storage.snapshot(), { unrelated: 'keep' });
});

test('unknown immediate receipt readback drift is never overwritten by rollback', async () => {
  const {
    recordExplicitLocalChoice, INSTALLATION_DIGEST_KEY,
    PREFERENCE_RECEIPT_KEY, PREFERENCE_REVISION_KEY,
  } = await fresh();
  const original = {
    [INSTALLATION_DIGEST_KEY]: validInstallationDigest,
  };
  const storage = memoryStorage(original);
  const originalSet = storage.setItem;
  let mutate = true;
  let driftedReceipt;
  storage.setItem = (key, value) => {
    const stored = mutate && key === PREFERENCE_RECEIPT_KEY ? `${value} ` : value;
    if (key === PREFERENCE_RECEIPT_KEY) driftedReceipt = stored;
    originalSet.call(storage, key, stored);
    if (key === PREFERENCE_RECEIPT_KEY) mutate = false;
  };
  assert.equal(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled, surface: 'first-run',
  }), null);
  assert.deepEqual(storage.snapshot(), {
    ...original,
    [PREFERENCE_REVISION_KEY]: '1',
    [PREFERENCE_RECEIPT_KEY]: driftedReceipt,
  });
});

test('inputs are not mutated and storage source names no accounts or network APIs', async () => {
  const module = await fresh();
  const storage = memoryStorage();
  const preference = { enabled: true, language: 'ENG', source: 'external' };
  const before = structuredClone(preference);
  assert.ok(module.recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: preference,
    globalLanguage: 'ENG', surface: 'subtitle-settings',
  }));
  assert.deepEqual(preference, before);
  const source = await readFile(new URL('../src/routes/Player/intelligentSubtitles/preference-store.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /fetch\(|XMLHttpRequest|account|deviceId|packageName/i);
});

test('accessor-backed and custom-prototype preferences fail before storage or getter access', async () => {
  const { recordExplicitLocalChoice } = await fresh();
  let reads = 0;
  const accessorPreference = {};
  Object.defineProperty(accessorPreference, 'enabled', {
    enumerable: true,
    get() { reads += 1; return true; },
  });
  const accessorStorage = memoryStorage();
  assert.equal(recordExplicitLocalChoice({
    storage: accessorStorage,
    randomBytes: entropy(),
    sessionPreference: accessorPreference,
    surface: 'first-run',
  }), null);
  assert.equal(reads, 0);
  assert.equal(accessorStorage.operations.length, 0);

  const inheritedPreference = Object.assign(Object.create({
    enabled: true, language: 'eng', source: 'embedded',
  }), { enabled: true, language: 'eng', source: 'embedded' });
  const inheritedStorage = memoryStorage();
  assert.equal(recordExplicitLocalChoice({
    storage: inheritedStorage,
    randomBytes: entropy(),
    sessionPreference: inheritedPreference,
    surface: 'subtitle-settings',
  }), null);
  assert.equal(inheritedStorage.operations.length, 0);
});


test('late concurrent digest drift rejects promotion without overwriting the other writer', async () => {
  const { recordExplicitLocalChoice, INSTALLATION_DIGEST_KEY, PREFERENCE_RECEIPT_KEY } = await fresh();
  const storage = memoryStorage();
  const originalGet = storage.getItem.bind(storage);
  const originalSet = storage.setItem.bind(storage);
  let digestReads = 0;
  const concurrentDigest = otherInstallationDigest;
  storage.getItem = (key) => {
    if (key === INSTALLATION_DIGEST_KEY && ++digestReads === 7) {
      originalSet(key, concurrentDigest);
    }
    return originalGet(key);
  };
  assert.equal(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'subtitle-settings',
  }), null);
  assert.equal(storage.snapshot()[INSTALLATION_DIGEST_KEY], concurrentDigest);
  assert.ok(storage.snapshot()[PREFERENCE_RECEIPT_KEY]);
});

test('concurrent digest acquired before this transaction is never removed by rollback', async () => {
  const {
    recordExplicitLocalChoice, INSTALLATION_DIGEST_KEY, PREFERENCE_REVISION_KEY,
  } = await fresh();
  const storage = memoryStorage();
  const originalGet = storage.getItem.bind(storage);
  const originalSet = storage.setItem.bind(storage);
  let digestReads = 0;
  const concurrentDigest = otherInstallationDigest;
  storage.getItem = (key) => {
    if (key === INSTALLATION_DIGEST_KEY && ++digestReads === 2) {
      originalSet(key, concurrentDigest);
    }
    return originalGet(key);
  };
  storage.setItem = (key, value) => {
    if (key === PREFERENCE_REVISION_KEY) throw new Error('force transaction failure');
    originalSet(key, value);
  };
  assert.equal(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'subtitle-settings',
  }), null);
  assert.equal(storage.snapshot()[INSTALLATION_DIGEST_KEY], concurrentDigest);
  assert.equal(storage.snapshot()[PREFERENCE_REVISION_KEY], undefined);
});

test('concurrent generation observed during identity acquisition is never overwritten', async () => {
  const {
    recordExplicitLocalChoice, INSTALLATION_DIGEST_KEY,
    PREFERENCE_RECEIPT_KEY, PREFERENCE_REVISION_KEY,
  } = await fresh();
  const original = memoryStorage();
  assert.ok(recordExplicitLocalChoice({
    storage: original, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'first-run',
  }));
  const concurrent = memoryStorage(original.snapshot());
  assert.ok(recordExplicitLocalChoice({
    storage: concurrent,
    sessionPreference: { enabled: true, language: 'fra', source: 'external' },
    globalLanguage: 'fra', surface: 'subtitle-settings',
  }));
  const concurrentGeneration = concurrent.snapshot();

  const storage = memoryStorage(original.snapshot());
  const originalGet = storage.getItem.bind(storage);
  const originalSet = storage.setItem.bind(storage);
  let digestReads = 0;
  storage.getItem = (key) => {
    if (key === INSTALLATION_DIGEST_KEY && ++digestReads === 2) {
      originalSet(PREFERENCE_REVISION_KEY, concurrentGeneration[PREFERENCE_REVISION_KEY]);
      originalSet(PREFERENCE_RECEIPT_KEY, concurrentGeneration[PREFERENCE_RECEIPT_KEY]);
    }
    return originalGet(key);
  };

  assert.equal(recordExplicitLocalChoice({
    storage,
    sessionPreference: { enabled: true, language: 'spa', source: 'embedded' },
    globalLanguage: 'spa', surface: 'subtitle-settings',
  }), null);
  assert.deepEqual(storage.snapshot(), concurrentGeneration);
});

test('concurrent generation committed between revision and receipt writes is preserved', async () => {
  const {
    recordExplicitLocalChoice, PREFERENCE_RECEIPT_KEY, PREFERENCE_REVISION_KEY,
  } = await fresh();
  const original = memoryStorage();
  assert.ok(recordExplicitLocalChoice({
    storage: original, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'first-run',
  }));
  const concurrent = memoryStorage(original.snapshot());
  assert.ok(recordExplicitLocalChoice({
    storage: concurrent,
    sessionPreference: { enabled: true, language: 'fra', source: 'external' },
    globalLanguage: 'fra', surface: 'subtitle-settings',
  }));
  const concurrentGeneration = concurrent.snapshot();

  const storage = memoryStorage(original.snapshot());
  const originalSet = storage.setItem.bind(storage);
  let injected = false;
  storage.setItem = (key, value) => {
    originalSet(key, value);
    if (!injected && key === PREFERENCE_REVISION_KEY &&
            value === concurrentGeneration[PREFERENCE_REVISION_KEY]) {
      injected = true;
      originalSet(PREFERENCE_RECEIPT_KEY, concurrentGeneration[PREFERENCE_RECEIPT_KEY]);
    }
  };

  assert.equal(recordExplicitLocalChoice({
    storage,
    sessionPreference: { enabled: true, language: 'spa', source: 'embedded' },
    globalLanguage: 'spa', surface: 'subtitle-settings',
  }), null);
  assert.equal(injected, true);
  assert.deepEqual(storage.snapshot(), concurrentGeneration);
});

test('late concurrent receipt drift rejects promotion without restoring stale evidence', async () => {
  const { recordExplicitLocalChoice, PREFERENCE_RECEIPT_KEY } = await fresh();
  const storage = memoryStorage();
  const originalGet = storage.getItem.bind(storage);
  const originalSet = storage.setItem.bind(storage);
  let receiptReads = 0;
  const concurrentReceipt = '{"concurrent":true}';
  storage.getItem = (key) => {
    if (key === PREFERENCE_RECEIPT_KEY && ++receiptReads === 3) {
      originalSet(key, concurrentReceipt);
    }
    return originalGet(key);
  };
  assert.equal(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'subtitle-settings',
  }), null);
  assert.equal(storage.snapshot()[PREFERENCE_RECEIPT_KEY], concurrentReceipt);
});

test('rollback preserves receipt drift introduced while an earlier key is restored', async () => {
  const {
    recordExplicitLocalChoice, INSTALLATION_DIGEST_KEY, PREFERENCE_RECEIPT_KEY,
  } = await fresh();
  const storage = memoryStorage();
  const originalRemove = storage.removeItem.bind(storage);
  const originalSet = storage.setItem.bind(storage);
  const concurrentReceipt = '{"concurrent":"during-rollback"}';
  let injected = false;
  storage.setItem = (key, value) => {
    if (key === PREFERENCE_RECEIPT_KEY) throw new Error('force receipt write failure');
    originalSet(key, value);
  };
  storage.removeItem = (key) => {
    originalRemove(key);
    if (!injected && key === INSTALLATION_DIGEST_KEY) {
      injected = true;
      originalSet(PREFERENCE_RECEIPT_KEY, concurrentReceipt);
    }
  };

  assert.equal(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'first-run',
  }), null);
  assert.equal(injected, true);
  assert.equal(storage.snapshot()[PREFERENCE_RECEIPT_KEY], concurrentReceipt);
});

test('post-import Map replacement cannot disguise concurrent receipt drift during rollback', async () => {
  const module = await fresh();
  const {
    recordExplicitLocalChoice, PREFERENCE_RECEIPT_KEY,
  } = module;
  const storage = memoryStorage();
  const originalGet = storage.getItem.bind(storage);
  const originalSet = storage.setItem.bind(storage);
  let receiptReads = 0;
  const concurrentReceipt = '{"concurrent":"map-replacement"}';
  storage.getItem = (key) => {
    if (key === PREFERENCE_RECEIPT_KEY && ++receiptReads === 3) {
      originalSet(key, concurrentReceipt);
    }
    return originalGet(key);
  };

  const NativeMap = globalThis.Map;
  globalThis.Map = class ForgedMap extends NativeMap {
    get(key) {
      return key === PREFERENCE_RECEIPT_KEY ? concurrentReceipt : super.get(key);
    }
    has(key) {
      return key === PREFERENCE_RECEIPT_KEY ? true : super.has(key);
    }
  };
  try {
    assert.equal(recordExplicitLocalChoice({
      storage, randomBytes: entropy(), sessionPreference: enabled,
      globalLanguage: 'eng', surface: 'subtitle-settings',
    }), null);
  } finally {
    globalThis.Map = NativeMap;
  }
  assert.equal(storage.snapshot()[PREFERENCE_RECEIPT_KEY], concurrentReceipt);
});

test('post-import Array replacement cannot disguise concurrent receipt drift during rollback', async () => {
  const module = await fresh();
  const {
    recordExplicitLocalChoice, PREFERENCE_RECEIPT_KEY,
  } = module;
  const storage = memoryStorage();
  const originalGet = storage.getItem.bind(storage);
  const originalSet = storage.setItem.bind(storage);
  let receiptReads = 0;
  const concurrentReceipt = '{"concurrent":"array-replacement"}';
  storage.getItem = (key) => {
    if (key === PREFERENCE_RECEIPT_KEY && ++receiptReads === 3) {
      originalSet(key, concurrentReceipt);
    }
    return originalGet(key);
  };

  const originals = {
    every: Array.prototype.every,
    includes: Array.prototype.includes,
    map: Array.prototype.map,
    some: Array.prototype.some,
  };
  let replacementCalls = 0;
  Array.prototype.every = () => { replacementCalls += 1; return true; };
  Array.prototype.includes = () => { replacementCalls += 1; return true; };
  Array.prototype.map = () => { replacementCalls += 1; return []; };
  Array.prototype.some = () => { replacementCalls += 1; return false; };
  try {
    assert.equal(recordExplicitLocalChoice({
      storage, randomBytes: entropy(), sessionPreference: enabled,
      globalLanguage: 'eng', surface: 'subtitle-settings',
    }), null);
  } finally {
    Array.prototype.every = originals.every;
    Array.prototype.includes = originals.includes;
    Array.prototype.map = originals.map;
    Array.prototype.some = originals.some;
  }
  assert.equal(replacementCalls, 0);
  assert.equal(storage.snapshot()[PREFERENCE_RECEIPT_KEY], concurrentReceipt);
});

test('late concurrent revision drift rejects promotion without restoring stale generation', async () => {
  const { recordExplicitLocalChoice, PREFERENCE_REVISION_KEY } = await fresh();
  const storage = memoryStorage();
  const originalGet = storage.getItem.bind(storage);
  const originalSet = storage.setItem.bind(storage);
  let revisionReads = 0;
  const concurrentRevision = '9';
  storage.getItem = (key) => {
    if (key === PREFERENCE_REVISION_KEY && ++revisionReads === 3) {
      originalSet(key, concurrentRevision);
    }
    return originalGet(key);
  };
  assert.equal(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'subtitle-settings',
  }), null);
  assert.equal(storage.snapshot()[PREFERENCE_REVISION_KEY], concurrentRevision);
});

test('fresh explicit choice upgrades a valid pre-marker receipt and advances its revision', async () => {
  const {
    recordExplicitLocalChoice, PREFERENCE_REVISION_KEY,
  } = await fresh();
  const storage = memoryStorage();
  assert.ok(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'subtitle-settings',
  }));
  storage.removeItem(PREFERENCE_REVISION_KEY);
  const promoted = recordExplicitLocalChoice({
    storage,
    randomBytes: () => {
      throw new Error('existing installation identity must be reused');
    },
    sessionPreference: {enabled: true, language: 'fra', source: 'external'},
    globalLanguage: 'fra',
    surface: 'subtitle-settings',
  });
  assert.equal(promoted?.preferenceRevision, 2);
  assert.equal(promoted?.binding.sessionLanguage, 'fra');
  assert.equal(promoted?.binding.sessionSource, 'external');
  assert.equal(storage.snapshot()[PREFERENCE_REVISION_KEY], '2');
});

test('corrupt pre-marker evidence remains unchanged on a fresh explicit choice', async () => {
  const {
    recordExplicitLocalChoice, INSTALLATION_DIGEST_KEY, PREFERENCE_RECEIPT_KEY,
  } = await fresh();
  const seed = {
    [INSTALLATION_DIGEST_KEY]: validInstallationDigest,
    [PREFERENCE_RECEIPT_KEY]: '{',
  };
  const storage = memoryStorage(seed);
  assert.equal(recordExplicitLocalChoice({
    storage, randomBytes: entropy(), sessionPreference: enabled,
    globalLanguage: 'eng', surface: 'subtitle-settings',
  }), null);
  assert.deepEqual(storage.snapshot(), seed);
});

test('storage method accessors fail closed instead of escaping store entry points', async () => {
  const {
    ensureInstallationDigest, loadStoredPreference, recordExplicitLocalChoice,
  } = await fresh();
  for (const method of ['getItem', 'setItem', 'removeItem']) {
    const storage = {};
    for (const name of ['getItem', 'setItem', 'removeItem']) {
      Object.defineProperty(storage, name, {
        configurable: true,
        get() {
          if (name === method) throw new Error(`${name} accessor escaped`);
          return () => null;
        },
      });
    }
    assert.doesNotThrow(() => assert.equal(
      ensureInstallationDigest({ storage, randomBytes: entropy() }), null,
    ), `ensure ${method}`);
    assert.doesNotThrow(() => assert.equal(loadStoredPreference({
      storage, sessionPreference: enabled,
    }), null), `load ${method}`);
    assert.doesNotThrow(() => assert.equal(recordExplicitLocalChoice({
      storage, randomBytes: entropy(), sessionPreference: enabled,
      surface: 'subtitle-settings',
    }), null), `record ${method}`);
  }
});

test('Foundation provenance snapshots reject oversized, over-deep and cyclic record graphs', async () => {
  const { snapshotPreferenceDataRecord } = await import(
    `../src/routes/Player/intelligentSubtitles/preference-provenance.mjs?graph=${Math.random()}`
  );
  const wide = Object.fromEntries(
    Array.from({ length: 17 }, (_, index) => [`field${index}`, index]),
  );
  const deep = {};
  let cursor = deep;
  for (let depth = 0; depth < 5; depth += 1) {
    cursor.next = {};
    cursor = cursor.next;
  }
  const cyclic = {};
  cyclic.self = cyclic;
  for (const value of [wide, deep, cyclic]) {
    assert.equal(snapshotPreferenceDataRecord({ value }, ['value']), null);
  }
});

test('Foundation clone primitive remains pinned after module evaluation', async () => {
  const provenance = await import(
    `../src/routes/Player/intelligentSubtitles/preference-provenance.mjs?clone=${Math.random()}`
  );
  const original = globalThis.structuredClone;
  let replacementCalls = 0;
  globalThis.structuredClone = () => {
    replacementCalls += 1;
    return { enabled: false, accountHydrated: true };
  };
  try {
    const snapshot = provenance.snapshotPreferenceDataRecord(
      { enabled: true }, ['enabled'], ['enabled'],
    );
    assert.deepEqual(snapshot, { enabled: true });
    assert.equal(Object.isFrozen(snapshot), true);
    assert.equal(replacementCalls, 0);
  } finally {
    globalThis.structuredClone = original;
  }
});

test('Foundation reflection boundary remains pinned after module evaluation', async () => {
  const provenance = await import(
    `../src/routes/Player/intelligentSubtitles/preference-provenance.mjs?reflection=${Math.random()}`
  );
  const originals = {
    hasOwn: Object.hasOwn,
    getPrototypeOf: Object.getPrototypeOf,
    getOwnPropertyDescriptors: Object.getOwnPropertyDescriptors,
    ownKeys: Reflect.ownKeys,
    fromEntries: Object.fromEntries,
    freeze: Object.freeze,
  };
  let replacementCalls = 0;
  let snapshot;
  Object.hasOwn = () => { replacementCalls += 1; return false; };
  Object.getPrototypeOf = () => { replacementCalls += 1; return null; };
  Object.getOwnPropertyDescriptors = () => {
    replacementCalls += 1;
    return { enabled: { enumerable: true, value: false } };
  };
  Reflect.ownKeys = () => { replacementCalls += 1; return []; };
  Object.fromEntries = () => { replacementCalls += 1; return { enabled: false }; };
  Object.freeze = () => { replacementCalls += 1; return { enabled: false }; };
  try {
    snapshot = provenance.snapshotPreferenceDataRecord(
      { enabled: true }, ['enabled'], ['enabled'],
    );
  } finally {
    Object.hasOwn = originals.hasOwn;
    Object.getPrototypeOf = originals.getPrototypeOf;
    Object.getOwnPropertyDescriptors = originals.getOwnPropertyDescriptors;
    Reflect.ownKeys = originals.ownKeys;
    Object.fromEntries = originals.fromEntries;
    Object.freeze = originals.freeze;
  }
  assert.deepEqual(snapshot, { enabled: true });
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(replacementCalls, 0);
});

test('Foundation revision validation ignores post-load safe-integer replacement', async () => {
  const provenance = await import(
    `../src/routes/Player/intelligentSubtitles/preference-provenance.mjs?integer=${Math.random()}`
  );
  const receipt = await import(
    `../src/routes/Player/intelligentSubtitles/preference-receipt.mjs?integer=${Math.random()}`
  );
  const sessionPreference = { enabled: true, language: 'eng', source: 'embedded' };
  const preferenceRevision = 1.5;
  const binding = provenance.preferenceBinding({
    sessionPreference, globalLanguage: 'eng',
  });
  const preferenceProvenance = {
    schemaVersion: 1,
    kind: 'same-installation-setting',
    installationDigest: validInstallationDigest,
    preferenceRevision,
    binding,
  };
  const original = Number.isSafeInteger;
  let replacementCalls = 0;
  Number.isSafeInteger = () => { replacementCalls += 1; return true; };
  try {
    assert.equal(provenance.verifySubtitlePreferenceProvenance({
      activeInstallationDigest: validInstallationDigest,
      preferenceRevision,
      sessionPreference,
      globalLanguage: 'eng',
      preferenceProvenance,
    }), false);
    assert.equal(receipt.issueExplicitLocalChoiceReceipt({
      activeInstallationDigest: validInstallationDigest,
      preferenceRevision,
      sessionPreference,
      globalLanguage: 'eng',
      localChoiceEvent: {
        installationDigest: validInstallationDigest,
        preferenceRevision,
        surface: 'first-run',
        choice: 'enabled',
      },
    }), null);
    assert.equal(replacementCalls, 0);
  } finally {
    Number.isSafeInteger = original;
  }
});

test('Foundation receipt promotion ignores post-load array iteration replacement', async () => {
  const receiptModule = await import(
    `../src/routes/Player/intelligentSubtitles/preference-receipt.mjs?array=${Math.random()}`
  );
  const sessionPreference = { enabled: true, language: 'eng', source: 'embedded' };
  const receipt = receiptModule.issueExplicitLocalChoiceReceipt({
    activeInstallationDigest: validInstallationDigest,
    preferenceRevision: 1,
    sessionPreference,
    globalLanguage: 'eng',
    localChoiceEvent: {
      installationDigest: validInstallationDigest,
      preferenceRevision: 1,
      surface: 'first-run',
      choice: 'enabled',
    },
  });
  const originals = {
    every: Array.prototype.every,
    filter: Array.prototype.filter,
  };
  let replacementCalls = 0;
  let promoted;
  Array.prototype.every = () => {
    replacementCalls += 1;
    return true;
  };
  Array.prototype.filter = () => {
    replacementCalls += 1;
    return ['schemaVersion', 'kind', 'installationDigest',
      'preferenceRevision', 'surface', 'choice', 'binding'];
  };
  try {
    promoted = receiptModule.promoteStoredPreferenceReceipt({
      activeInstallationDigest: validInstallationDigest,
      sessionPreference,
      globalLanguage: 'eng',
      storedReceipt: receipt,
      storageReadback: {
        scope: 'installation-local',
        installationDigest: validInstallationDigest,
        preferenceRevision: 1,
        binding: { ...receipt.binding, sessionLanguage: 'fra' },
      },
    });
  } finally {
    Array.prototype.every = originals.every;
    Array.prototype.filter = originals.filter;
  }
  assert.equal(promoted, null);
  assert.equal(replacementCalls, 0);
});


test('Foundation digest validation ignores post-load placeholder primitive replacement', async () => {
  const provenance = await import(
    `../src/routes/Player/intelligentSubtitles/preference-provenance.mjs?digest=${Math.random()}`
  );
  const receipt = await import(
    `../src/routes/Player/intelligentSubtitles/preference-receipt.mjs?digest=${Math.random()}`
  );
  const placeholder = 'f'.repeat(64);
  const sessionPreference = { enabled: true, language: 'eng' };
  const globalLanguage = 'eng';
  const binding = provenance.preferenceBinding({ sessionPreference, globalLanguage });
  const preferenceProvenance = {
    schemaVersion: 1,
    kind: 'same-installation-setting',
    installationDigest: placeholder,
    preferenceRevision: 1,
    binding,
  };
  const OriginalSet = globalThis.Set;
  const sizeGetter = Object.getOwnPropertyDescriptor(OriginalSet.prototype, 'size').get;
  const stringSets = new WeakSet();
  const originalRepeat = String.prototype.repeat;
  let verified;
  let choiceRequired;
  let issued;
  try {
    globalThis.Set = class extends OriginalSet {
      constructor(iterable) {
        super(iterable);
        if (typeof iterable === 'string') stringSets.add(this);
      }
      get size() {
        return stringSets.has(this) ? 2 : sizeGetter.call(this);
      }
    };
    String.prototype.repeat = () => 'different';
    verified = provenance.verifySubtitlePreferenceProvenance({
      activeInstallationDigest: placeholder,
      preferenceRevision: 1,
      sessionPreference,
      globalLanguage,
      preferenceProvenance,
    });
    choiceRequired = provenance.needsSubtitlePreferenceChoice({
      activeInstallationDigest: placeholder,
      preferenceRevision: 1,
      sessionPreference,
      globalLanguage,
      preferenceProvenance,
    });
    issued = receipt.issueExplicitLocalChoiceReceipt({
      activeInstallationDigest: placeholder,
      preferenceRevision: 1,
      sessionPreference,
      globalLanguage,
      localChoiceEvent: {
        installationDigest: placeholder,
        preferenceRevision: 1,
        surface: 'subtitle-settings',
        choice: 'enabled',
      },
    });
  } finally {
    globalThis.Set = OriginalSet;
    String.prototype.repeat = originalRepeat;
  }
  assert.equal(verified, false);
  assert.equal(choiceRequired, true);
  assert.equal(issued, null);
});

test('Foundation membership decisions ignore post-load Set replacement', async () => {
  const provenance = await import(
    `../src/routes/Player/intelligentSubtitles/preference-provenance.mjs?membership=${Math.random()}`
  );
  const receipt = await import(
    `../src/routes/Player/intelligentSubtitles/preference-receipt.mjs?membership=${Math.random()}`
  );
  const sessionPreference = { enabled: true, language: 'eng' };
  const globalLanguage = 'eng';
  const binding = provenance.preferenceBinding({ sessionPreference, globalLanguage });
  const forgedKind = {
    schemaVersion: 1,
    kind: 'forged-kind',
    installationDigest: validInstallationDigest,
    preferenceRevision: 1,
    binding,
  };
  const originalHas = Set.prototype.has;
  Set.prototype.has = function (value) {
    if (value === 'forged-kind' || value === 'forged-surface') return true;
    return Reflect.apply(originalHas, this, [value]);
  };
  try {
    assert.equal(provenance.verifySubtitlePreferenceProvenance({
      activeInstallationDigest: validInstallationDigest,
      preferenceRevision: 1,
      sessionPreference,
      globalLanguage,
      preferenceProvenance: forgedKind,
    }), false);
    assert.equal(provenance.needsSubtitlePreferenceChoice({
      activeInstallationDigest: validInstallationDigest,
      preferenceRevision: 1,
      sessionPreference,
      globalLanguage,
      preferenceProvenance: forgedKind,
    }), true);
    assert.equal(receipt.issueExplicitLocalChoiceReceipt({
      activeInstallationDigest: validInstallationDigest,
      preferenceRevision: 1,
      sessionPreference,
      globalLanguage,
      localChoiceEvent: {
        installationDigest: validInstallationDigest,
        preferenceRevision: 1,
        surface: 'forged-surface',
        choice: 'enabled',
      },
    }), null);
  } finally {
    Set.prototype.has = originalHas;
  }
});

test('installation store accepts a genuine choice despite post-load Set replacement', async () => {
  const { recordExplicitLocalChoice } = await fresh();
  const storage = memoryStorage();
  const originalHas = Set.prototype.has;
  Set.prototype.has = function (value) {
    if (value === 'first-run') return false;
    return Reflect.apply(originalHas, this, [value]);
  };
  try {
    assert.ok(recordExplicitLocalChoice({
      storage,
      randomBytes: entropy(),
      sessionPreference: enabled,
      globalLanguage: 'eng',
      surface: 'first-run',
    }));
  } finally {
    Set.prototype.has = originalHas;
  }
});

