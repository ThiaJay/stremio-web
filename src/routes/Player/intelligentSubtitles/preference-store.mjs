import {
    subtitlePreferenceSnapshot,
    verifySubtitlePreferenceProvenance,
} from './preference-provenance.mjs';
import {
    issueExplicitLocalChoiceReceipt,
    promoteStoredPreferenceReceipt,
} from './preference-receipt.mjs';

export const INSTALLATION_DIGEST_KEY = 'stremio-enhanced.subtitle-provenance.installation.v1';
export const PREFERENCE_RECEIPT_KEY = 'stremio-enhanced.subtitle-provenance.receipt.v1';
export const PREFERENCE_REVISION_KEY = 'stremio-enhanced.subtitle-provenance.revision.v1';

const DIGEST = /^[0-9a-f]{64}$/;
const REVISION = /^[1-9][0-9]*$/;
const MAX_RECEIPT_BYTES = 4096;
const validSurface = (value) => value === 'first-run' || value === 'subtitle-settings';
const ENVELOPE_KEYS = ['schemaVersion', 'scope', 'receipt'];
const RECEIPT_KEYS = [
    'schemaVersion', 'kind', 'installationDigest', 'preferenceRevision',
    'surface', 'choice', 'binding',
];
const Uint8ArrayConstructor = Uint8Array;
const Uint8ArrayPrototype = Uint8ArrayConstructor.prototype;
const ObjectPrototype = Object.prototype;
const arrayIsArrayIntrinsic = Array.isArray;
const arrayEveryIntrinsic = Function.prototype.call.bind(Array.prototype.every);
const arrayIncludesIntrinsic = Function.prototype.call.bind(Array.prototype.includes);
const arrayJoinIntrinsic = Function.prototype.call.bind(Array.prototype.join);
const arraySomeIntrinsic = Function.prototype.call.bind(Array.prototype.some);
const jsonParseIntrinsic = JSON.parse;
const jsonStringifyIntrinsic = JSON.stringify;
const numberFromIntrinsic = Number;
const numberIsSafeIntegerIntrinsic = Number.isSafeInteger;
const numberMaxSafeInteger = Number.MAX_SAFE_INTEGER;
const numberToStringIntrinsic = Function.prototype.call.bind(Number.prototype.toString);
const objectDefinePropertyIntrinsic = Object.defineProperty.bind(Object);
const objectFreezeIntrinsic = Object.freeze;
const objectGetOwnPropertyDescriptorIntrinsic = Object.getOwnPropertyDescriptor;
const objectGetOwnPropertyDescriptorsIntrinsic = Object.getOwnPropertyDescriptors;
const objectGetPrototypeOfIntrinsic = Object.getPrototypeOf;
const objectHasOwnIntrinsic = Function.prototype.call.bind(Object.prototype.hasOwnProperty);
const objectKeysIntrinsic = Object.keys;
const reflectOwnKeysIntrinsic = Reflect.ownKeys;
const regExpTestIntrinsic = Function.prototype.call.bind(RegExp.prototype.test);
const stringFromIntrinsic = String;
const stringPadStartIntrinsic = Function.prototype.call.bind(String.prototype.padStart);
const typedArrayByteLengthGetter = objectGetOwnPropertyDescriptorIntrinsic(
    objectGetPrototypeOfIntrinsic(Uint8ArrayConstructor.prototype), 'byteLength',
).get;
const typedArrayByteLengthIntrinsic = Function.prototype.call.bind(typedArrayByteLengthGetter);
const own = (value, key) => objectHasOwnIntrinsic(value || {}, key);
const appendArrayValue = (values, value) => {
    objectDefinePropertyIntrinsic(values, values.length, {
        configurable: true,
        enumerable: true,
        value,
        writable: true,
    });
};
const snapshotRequest = (value, allowedKeys, requiredKeys) => {
    try {
        if (!value || typeof value !== 'object' || arrayIsArrayIntrinsic(value)) return null;
        const prototype = objectGetPrototypeOfIntrinsic(value);
        if (prototype !== ObjectPrototype && prototype !== null) return null;
        const descriptors = objectGetOwnPropertyDescriptorsIntrinsic(value);
        const keys = reflectOwnKeysIntrinsic(descriptors);
        if (arraySomeIntrinsic(keys, (key) => typeof key !== 'string' ||
                !arrayIncludesIntrinsic(allowedKeys, key) ||
                !descriptors[key].enumerable || !own(descriptors[key], 'value')) ||
                arraySomeIntrinsic(requiredKeys,
                    (key) => !arrayIncludesIntrinsic(keys, key))) return null;
        const record = {};
        let index = 0;
        while (index < keys.length) {
            const key = keys[index];
            objectDefinePropertyIntrinsic(record, key, {
                configurable: false,
                enumerable: true,
                value: descriptors[key].value,
                writable: false,
            });
            index += 1;
        }
        return objectFreezeIntrinsic(record);
    } catch {
        return null;
    }
};
const exactKeys = (value, keys) => {
    try {
        if (!value || typeof value !== 'object' || arrayIsArrayIntrinsic(value)) return false;
        const actual = objectKeysIntrinsic(value);
        return actual.length === keys.length &&
            arrayEveryIntrinsic(keys, (key) => arrayIncludesIntrinsic(actual, key));
    } catch {
        return false;
    }
};
const hasStorage = (storage) => {
    try {
        return Boolean(storage &&
            typeof storage.getItem === 'function' &&
            typeof storage.setItem === 'function' &&
            typeof storage.removeItem === 'function');
    } catch {
        return false;
    }
};
const safeGet = (storage, key) => {
    try {
        const value = storage.getItem(key);
        return value === null || typeof value === 'string' ? value : undefined;
    } catch {
        return undefined;
    }
};
const parseRevision = (value) => {
    if (typeof value !== 'string' || !regExpTestIntrinsic(REVISION, value)) return null;
    const parsed = numberFromIntrinsic(value);
    return numberIsSafeIntegerIntrinsic(parsed) &&
        stringFromIntrinsic(parsed) === value ? parsed : null;
};

const hasUint8ArrayPrototype = (value) => {
    let prototype = objectGetPrototypeOfIntrinsic(value);
    let depth = 0;
    while (prototype !== null && depth < 32) {
        if (prototype === Uint8ArrayPrototype) return true;
        prototype = objectGetPrototypeOfIntrinsic(prototype);
        depth += 1;
    }
    return false;
};
const bytesToDigest = (bytes) => {
    try {
        if (typedArrayByteLengthIntrinsic(bytes) !== 32 ||
                !hasUint8ArrayPrototype(bytes)) return null;
        const encoded = [];
        for (let index = 0; index < 32; index += 1) {
            const value = bytes[index];
            if (!numberIsSafeIntegerIntrinsic(value) || value < 0 || value > 255) return null;
            encoded[index] = stringPadStartIntrinsic(numberToStringIntrinsic(value, 16), 2, '0');
        }
        return arrayJoinIntrinsic(encoded, '');
    } catch {
        return null;
    }
};

// Restore only when every key still contains either its original value or a
// value written by this transaction. Unknown drift belongs to another writer
// and must never be overwritten by rollback.
const canRestoreValue = (key, raw, original, transactionWrites) => {
    if (raw === undefined) return false;
    if (raw === original) return true;
    let writeIndex = 0;
    while (writeIndex < transactionWrites.length) {
        if (transactionWrites[writeIndex][0] === key) {
            return raw === transactionWrites[writeIndex][1];
        }
        writeIndex += 1;
    }
    return false;
};

const restore = (storage, snapshots, transactionWrites = []) => {
    try {
        const current = [];
        let index = 0;
        while (index < snapshots.length) {
            current[index] = safeGet(storage, snapshots[index][0]);
            index += 1;
        }
        index = 0;
        while (index < snapshots.length) {
            const key = snapshots[index][0];
            const raw = current[index];
            if (!canRestoreValue(key, raw, snapshots[index][1], transactionWrites)) return false;
            index += 1;
        }
        index = 0;
        while (index < snapshots.length) {
            const key = snapshots[index][0];
            const raw = snapshots[index][1];
            // A storage implementation can expose a later writer while an
            // earlier key is being restored. Revalidate at the mutation edge
            // so rollback never deletes or replaces that newer evidence.
            if (!canRestoreValue(
                key, safeGet(storage, key), raw, transactionWrites,
            )) return false;
            if (raw === null) storage.removeItem(key);
            else storage.setItem(key, raw);
            index += 1;
        }
        index = 0;
        while (index < snapshots.length) {
            if (safeGet(storage, snapshots[index][0]) !== snapshots[index][1]) return false;
            index += 1;
        }
        return true;
    } catch {
        return false;
    }
};

const parseEnvelope = (raw, installationDigest) => {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_RECEIPT_BYTES) return null;
    let envelope;
    try {
        envelope = jsonParseIntrinsic(raw);
    } catch {
        return null;
    }
    if (!exactKeys(envelope, ENVELOPE_KEYS) || envelope.schemaVersion !== 1 ||
            envelope.scope !== 'installation-local' || !exactKeys(envelope.receipt, RECEIPT_KEYS)) return null;
    const receipt = envelope.receipt;
    if (receipt.kind !== 'explicit-local-choice' || receipt.installationDigest !== installationDigest ||
            !numberIsSafeIntegerIntrinsic(receipt.preferenceRevision) || receipt.preferenceRevision < 1) return null;
    const sessionPreference = {
        enabled: receipt.binding?.sessionEnabled,
        language: receipt.binding?.sessionLanguage,
        source: receipt.binding?.sessionSource,
    };
    if (!verifySubtitlePreferenceProvenance({
        activeInstallationDigest: installationDigest,
        sessionPreference,
        globalLanguage: receipt.binding?.globalLanguage,
        preferenceRevision: receipt.preferenceRevision,
        preferenceProvenance: receipt,
    })) return null;
    return objectFreezeIntrinsic({ envelope, receipt });
};

const acquireInstallationDigest = (storage, randomBytes) => {
    if (!hasStorage(storage)) return null;
    const before = safeGet(storage, INSTALLATION_DIGEST_KEY);
    if (before === undefined) return null;
    if (before !== null) return regExpTestIntrinsic(DIGEST, before) ?
        objectFreezeIntrinsic({ digest: before, created: false }) : null;
    if (typeof randomBytes !== 'function') return null;
    let generated;
    try {
        generated = bytesToDigest(randomBytes(32));
    } catch {
        return null;
    }
    if (!generated) return null;
    if (safeGet(storage, INSTALLATION_DIGEST_KEY) !== before) return null;
    try {
        storage.setItem(INSTALLATION_DIGEST_KEY, generated);
    } catch {
        restore(storage, [[INSTALLATION_DIGEST_KEY, before]], [[INSTALLATION_DIGEST_KEY, generated]]);
        return null;
    }
    if (safeGet(storage, INSTALLATION_DIGEST_KEY) !== generated) {
        restore(storage, [[INSTALLATION_DIGEST_KEY, before]], [[INSTALLATION_DIGEST_KEY, generated]]);
        return null;
    }
    return objectFreezeIntrinsic({ digest: generated, created: true });
};

export function ensureInstallationDigest(input = {}) {
    const request = snapshotRequest(input, ['storage', 'randomBytes'], ['storage']);
    if (!request) return null;
    const acquired = acquireInstallationDigest(request.storage, request.randomBytes);
    return acquired?.digest || null;
}

export function loadStoredPreference(input = {}) {
    const request = snapshotRequest(
        input,
        ['storage', 'sessionPreference', 'globalLanguage'],
        ['storage', 'sessionPreference'],
    );
    if (!request) return null;
    const { storage, sessionPreference, globalLanguage } = request;
    if (!hasStorage(storage)) return null;
    const installationDigest = safeGet(storage, INSTALLATION_DIGEST_KEY);
    if (!regExpTestIntrinsic(DIGEST, installationDigest || '')) return null;
    const revisionRaw = safeGet(storage, PREFERENCE_REVISION_KEY);
    const preferenceRevision = parseRevision(revisionRaw);
    if (preferenceRevision === null) return null;
    const receiptRaw = safeGet(storage, PREFERENCE_RECEIPT_KEY);
    const parsed = parseEnvelope(receiptRaw, installationDigest);
    if (!parsed || parsed.receipt.preferenceRevision !== preferenceRevision) return null;
    if (safeGet(storage, INSTALLATION_DIGEST_KEY) !== installationDigest ||
            safeGet(storage, PREFERENCE_REVISION_KEY) !== revisionRaw ||
            safeGet(storage, PREFERENCE_RECEIPT_KEY) !== receiptRaw) return null;
    const promoted = promoteStoredPreferenceReceipt({
        activeInstallationDigest: installationDigest,
        preferenceRevision,
        sessionPreference,
        globalLanguage,
        storedReceipt: parsed.receipt,
        storageReadback: {
            scope: 'installation-local',
            installationDigest,
            preferenceRevision: parsed.receipt.preferenceRevision,
            binding: parsed.receipt.binding,
        },
    });
    // Receipt promotion performs bounded cloning and validation. Recheck the
    // complete storage generation afterwards so a concurrent writer cannot
    // turn the returned authority into a stale pre-promotion snapshot.
    if (!promoted ||
            safeGet(storage, INSTALLATION_DIGEST_KEY) !== installationDigest ||
            safeGet(storage, PREFERENCE_REVISION_KEY) !== revisionRaw ||
            safeGet(storage, PREFERENCE_RECEIPT_KEY) !== receiptRaw) return null;
    return promoted;
}

export function recordExplicitLocalChoice(input = {}) {
    const request = snapshotRequest(
        input,
        ['storage', 'randomBytes', 'sessionPreference', 'globalLanguage', 'surface'],
        ['storage', 'sessionPreference', 'surface'],
    );
    if (!request) return null;
    const { storage, randomBytes, sessionPreference, globalLanguage, surface } = request;
    const preference = subtitlePreferenceSnapshot(sessionPreference);
    if (!hasStorage(storage) || !validSurface(surface) || !preference ||
            preference.enabled !== true) return null;
    const digestBefore = safeGet(storage, INSTALLATION_DIGEST_KEY);
    const revisionBefore = safeGet(storage, PREFERENCE_REVISION_KEY);
    const receiptBefore = safeGet(storage, PREFERENCE_RECEIPT_KEY);
    if (digestBefore === undefined || revisionBefore === undefined ||
            receiptBefore === undefined) return null;
    const snapshots = [
        [INSTALLATION_DIGEST_KEY, digestBefore],
        [PREFERENCE_REVISION_KEY, revisionBefore],
        [PREFERENCE_RECEIPT_KEY, receiptBefore],
    ];
    if (digestBefore === null && (revisionBefore !== null || receiptBefore !== null)) return null;
    if (revisionBefore !== null && receiptBefore === null) return null;
    const acquiredDigest = acquireInstallationDigest(storage, randomBytes);
    if (!acquiredDigest) return null;
    const installationDigest = acquiredDigest.digest;
    const digestWrite = acquiredDigest.created ?
        [[INSTALLATION_DIGEST_KEY, installationDigest]] : [];
    const rollbackDigest = () => restore(storage, snapshots, digestWrite);
    const previous = receiptBefore === null ? null : parseEnvelope(receiptBefore, installationDigest);
    const revisionMarker = parseRevision(revisionBefore);
    const previousRevision = revisionMarker ??
        (revisionBefore === null && previous ? previous.receipt.preferenceRevision : null);
    if (receiptBefore !== null && (!previous || previousRevision === null ||
            (revisionMarker !== null &&
                previous.receipt.preferenceRevision !== revisionMarker))) {
        rollbackDigest();
        return null;
    }
    const currentRevision = previousRevision || 0;
    if (currentRevision >= numberMaxSafeInteger) {
        rollbackDigest();
        return null;
    }
    const preferenceRevision = currentRevision + 1;
    const receipt = issueExplicitLocalChoiceReceipt({
        activeInstallationDigest: installationDigest,
        preferenceRevision,
        sessionPreference: preference,
        globalLanguage,
        localChoiceEvent: {
            installationDigest,
            preferenceRevision,
            surface,
            choice: 'enabled',
        },
    });
    if (!receipt) {
        rollbackDigest();
        return null;
    }
    let raw;
    try {
        raw = jsonStringifyIntrinsic({
            schemaVersion: 1,
            scope: 'installation-local',
            receipt,
        });
    } catch {
        rollbackDigest();
        return null;
    }
    if (typeof raw !== 'string' || raw.length > MAX_RECEIPT_BYTES) {
        rollbackDigest();
        return null;
    }
    const transactionWrites = [];
    let writeIndex = 0;
    while (writeIndex < digestWrite.length) {
        appendArrayValue(transactionWrites, digestWrite[writeIndex]);
        writeIndex += 1;
    }
    appendArrayValue(
        transactionWrites,
        [PREFERENCE_REVISION_KEY, stringFromIntrinsic(preferenceRevision)],
    );
    appendArrayValue(transactionWrites, [PREFERENCE_RECEIPT_KEY, raw]);
    const rollbackTransaction = (written = transactionWrites) => restore(storage, snapshots, written);
    if (safeGet(storage, INSTALLATION_DIGEST_KEY) !== installationDigest ||
            safeGet(storage, PREFERENCE_REVISION_KEY) !== revisionBefore ||
            safeGet(storage, PREFERENCE_RECEIPT_KEY) !== receiptBefore) {
        rollbackDigest();
        return null;
    }
    try {
        storage.setItem(PREFERENCE_REVISION_KEY, stringFromIntrinsic(preferenceRevision));
        // A second context can commit the same next revision with a different
        // receipt between these two storage writes. Re-read the whole generation
        // before this transaction writes its receipt so that newer evidence is
        // preserved instead of being silently replaced.
        if (safeGet(storage, INSTALLATION_DIGEST_KEY) !== installationDigest ||
                safeGet(storage, PREFERENCE_REVISION_KEY) !== stringFromIntrinsic(preferenceRevision) ||
                safeGet(storage, PREFERENCE_RECEIPT_KEY) !== receiptBefore) {
            rollbackTransaction();
            return null;
        }
        storage.setItem(PREFERENCE_RECEIPT_KEY, raw);
    } catch {
        rollbackTransaction();
        return null;
    }
    const digestReadback = safeGet(storage, INSTALLATION_DIGEST_KEY);
    const revisionReadback = safeGet(storage, PREFERENCE_REVISION_KEY);
    const receiptReadback = safeGet(storage, PREFERENCE_RECEIPT_KEY);
    if (digestReadback !== installationDigest ||
            revisionReadback !== stringFromIntrinsic(preferenceRevision) || receiptReadback !== raw) {
        rollbackTransaction();
        return null;
    }
    const parsed = parseEnvelope(receiptReadback, installationDigest);
    const promoted = parsed && promoteStoredPreferenceReceipt({
        activeInstallationDigest: installationDigest,
        preferenceRevision,
        sessionPreference: preference,
        globalLanguage,
        storedReceipt: parsed.receipt,
        storageReadback: {
            scope: 'installation-local',
            installationDigest,
            preferenceRevision,
            binding: parsed.receipt.binding,
        },
    });
    if (!promoted || safeGet(storage, INSTALLATION_DIGEST_KEY) !== installationDigest ||
            safeGet(storage, PREFERENCE_REVISION_KEY) !== stringFromIntrinsic(preferenceRevision) ||
            safeGet(storage, PREFERENCE_RECEIPT_KEY) !== raw) {
        rollbackTransaction();
        return null;
    }
    return promoted;
}

