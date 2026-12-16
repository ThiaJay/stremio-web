import policy from '../enhancedSubtitlePolicy.js';
import {
    INSTALLATION_DIGEST_KEY,
    PREFERENCE_RECEIPT_KEY,
    PREFERENCE_REVISION_KEY,
    loadStoredPreference,
} from './preference-store.mjs';

// This is an authority boundary. Capture every platform primitive used to
// inspect, copy, compare and freeze records once, before another same-realm
// script can replace those primitives and redefine the stored preference.
const arrayIsArrayIntrinsic = Array.isArray.bind(Array);
const arrayPrototype = Array.prototype;
const arrayEveryMethod = Array.prototype.every;
const arrayIncludesMethod = Array.prototype.includes;
const arraySomeMethod = Array.prototype.some;
const definePropertyIntrinsic = Object.defineProperty.bind(Object);
const freezeIntrinsic = Object.freeze.bind(Object);
const getOwnPropertyDescriptorsIntrinsic =
    Object.getOwnPropertyDescriptors.bind(Object);
const getOwnPropertyNamesIntrinsic = Object.getOwnPropertyNames.bind(Object);
const getOwnPropertySymbolsIntrinsic = Object.getOwnPropertySymbols.bind(Object);
const getPrototypeOfIntrinsic = Object.getPrototypeOf.bind(Object);
const hasOwnIntrinsic = Object.hasOwn.bind(Object);
const isSafeIntegerIntrinsic = Number.isSafeInteger.bind(Number);
const plainObjectPrototype = Object.prototype;
const reflectApplyIntrinsic = Reflect.apply.bind(Reflect);
const ownKeysIntrinsic = Reflect.ownKeys.bind(Reflect);
const stringIntrinsic = String;
const arrayEveryIntrinsic = (values, predicate) =>
    reflectApplyIntrinsic(arrayEveryMethod, values, [predicate]);
const arrayIncludesIntrinsic = (values, item) =>
    reflectApplyIntrinsic(arrayIncludesMethod, values, [item]);
const arraySomeIntrinsic = (values, predicate) =>
    reflectApplyIntrinsic(arraySomeMethod, values, [predicate]);
const policyNormalise = policy.normalise.bind(policy);
const policyStorageKey = policy.STORAGE_KEY;

export const PLAYER_STORAGE_KEYS = freezeIntrinsic([
    policyStorageKey,
    INSTALLATION_DIGEST_KEY,
    PREFERENCE_RECEIPT_KEY,
    PREFERENCE_REVISION_KEY,
]);

export const PLAYER_PREFERENCE_EVENT = 'stremio-enhanced:subtitle-preference-stored-v1';

const POLICY_FIELDS = freezeIntrinsic([
    'mode',
    'understoodLanguages',
    'subtitleLanguages',
    'preferUnderstoodAudio',
    'unknownAudio',
    'suspectedPictureSubtitles',
    'allowHearingImpaired',
    'allowForcedOnly',
    'forcedTranslationsForUnderstoodAudio',
]);
const REQUEST_FIELDS = freezeIntrinsic(['storage', 'options']);
const parseJson = JSON.parse;

const snapshotDataRecord = (fields, descriptors) => {
    const values = {};
    let index = 0;
    while (index < fields.length) {
        const field = fields[index];
        definePropertyIntrinsic(values, field, {
            configurable: true,
            enumerable: true,
            value: descriptors[field].value,
            writable: true,
        });
        index += 1;
    }
    return values;
};

const snapshotRequest = (candidate) => {
    try {
        if (!candidate || typeof candidate !== 'object' || arrayIsArrayIntrinsic(candidate)) return null;
        const prototype = getPrototypeOfIntrinsic(candidate);
        if (prototype !== plainObjectPrototype && prototype !== null) return null;
        const descriptors = getOwnPropertyDescriptorsIntrinsic(candidate);
        const keys = ownKeysIntrinsic(descriptors);
        if (keys.length !== REQUEST_FIELDS.length ||
                arraySomeIntrinsic(REQUEST_FIELDS, (field) => !arrayIncludesIntrinsic(keys, field)) ||
                arraySomeIntrinsic(keys, (key) => typeof key !== 'string' ||
                    !arrayIncludesIntrinsic(REQUEST_FIELDS, key) ||
                    descriptors[key].enumerable !== true ||
                    !hasOwnIntrinsic(descriptors[key], 'value'))) return null;
        return freezeIntrinsic(snapshotDataRecord(REQUEST_FIELDS, descriptors));
    } catch {
        return null;
    }
};

const sameList = (left, right) => arrayIsArrayIntrinsic(left) && arrayIsArrayIntrinsic(right) &&
    left.length === right.length &&
    arrayEveryIntrinsic(left, (value, index) => value === right[index]);

const appendSnapshotValue = (values, value) => {
    definePropertyIntrinsic(values, values.length, {
        configurable: true,
        enumerable: true,
        value,
        writable: true,
    });
};

const samePolicy = (left, right) => left && right &&
    left.mode === right.mode &&
    sameList(left.understoodLanguages, right.understoodLanguages) &&
    sameList(left.subtitleLanguages, right.subtitleLanguages) &&
    left.preferUnderstoodAudio === right.preferUnderstoodAudio &&
    left.unknownAudio === right.unknownAudio &&
    left.suspectedPictureSubtitles === right.suspectedPictureSubtitles &&
    left.allowHearingImpaired === right.allowHearingImpaired &&
    left.allowForcedOnly === right.allowForcedOnly &&
    left.forcedTranslationsForUnderstoodAudio === right.forcedTranslationsForUnderstoodAudio;

const snapshotExactList = (candidate) => {
    try {
        if (!arrayIsArrayIntrinsic(candidate) || getPrototypeOfIntrinsic(candidate) !== arrayPrototype ||
                getOwnPropertySymbolsIntrinsic(candidate).length !== 0) return false;
        const descriptors = getOwnPropertyDescriptorsIntrinsic(candidate);
        const length = descriptors.length;
        if (!length || !hasOwnIntrinsic(length, 'value') ||
                !isSafeIntegerIntrinsic(length.value) || length.value < 1 || length.value > 8) return null;
        const names = getOwnPropertyNamesIntrinsic(candidate);
        const expectedNames = [];
        appendSnapshotValue(expectedNames, 'length');
        for (let index = 0; index < length.value; index += 1) {
            appendSnapshotValue(expectedNames, stringIntrinsic(index));
        }
        if (names.length !== expectedNames.length ||
                !arrayEveryIntrinsic(expectedNames,
                    (name) => arrayIncludesIntrinsic(names, name))) return null;
        const values = [];
        for (let index = 0; index < length.value; index += 1) {
            const descriptor = descriptors[stringIntrinsic(index)];
            if (!descriptor || descriptor.enumerable !== true ||
                    !hasOwnIntrinsic(descriptor, 'value') ||
                    typeof descriptor.value !== 'string') return null;
            appendSnapshotValue(values, descriptor.value);
        }
        return freezeIntrinsic(values);
    } catch {
        return null;
    }
};

const snapshotExactPolicy = (candidate) => {
    try {
        if (!candidate || typeof candidate !== 'object' || arrayIsArrayIntrinsic(candidate) ||
                getPrototypeOfIntrinsic(candidate) !== plainObjectPrototype ||
                getOwnPropertySymbolsIntrinsic(candidate).length !== 0) return null;
        const names = getOwnPropertyNamesIntrinsic(candidate);
        if (names.length !== POLICY_FIELDS.length ||
                !arrayEveryIntrinsic(POLICY_FIELDS,
                    (field) => arrayIncludesIntrinsic(names, field))) return null;
        const descriptors = getOwnPropertyDescriptorsIntrinsic(candidate);
        if (!arrayEveryIntrinsic(POLICY_FIELDS,
            (field) => descriptors[field]?.enumerable === true &&
                hasOwnIntrinsic(descriptors[field], 'value'))) return null;
        const understoodLanguages = snapshotExactList(descriptors.understoodLanguages.value);
        const subtitleLanguages = snapshotExactList(descriptors.subtitleLanguages.value);
        if (!understoodLanguages || !subtitleLanguages) return null;
        const values = snapshotDataRecord(POLICY_FIELDS, descriptors);
        if (typeof values.mode !== 'string' || typeof values.preferUnderstoodAudio !== 'boolean' ||
                typeof values.unknownAudio !== 'string' ||
                typeof values.suspectedPictureSubtitles !== 'string' ||
                typeof values.allowHearingImpaired !== 'boolean' ||
                typeof values.allowForcedOnly !== 'boolean' ||
                typeof values.forcedTranslationsForUnderstoodAudio !== 'boolean') return null;
        return freezeIntrinsic({ ...values, understoodLanguages, subtitleLanguages });
    } catch {
        return null;
    }
};
const readPlayerStoredTuple = (storage) => {
    let getItem;
    try {
        getItem = storage?.getItem;
    } catch {
        return null;
    }
    if (typeof getItem !== 'function') return null;
    let policyRaw;
    let installationDigestRaw;
    let receiptRaw;
    let revisionRaw;
    try {
        policyRaw = reflectApplyIntrinsic(getItem, storage, [policyStorageKey]);
        installationDigestRaw = reflectApplyIntrinsic(getItem, storage, [INSTALLATION_DIGEST_KEY]);
        receiptRaw = reflectApplyIntrinsic(getItem, storage, [PREFERENCE_RECEIPT_KEY]);
        revisionRaw = reflectApplyIntrinsic(getItem, storage, [PREFERENCE_REVISION_KEY]);
    } catch {
        return null;
    }
    if ((installationDigestRaw !== null && typeof installationDigestRaw !== 'string') ||
            (receiptRaw !== null && typeof receiptRaw !== 'string') ||
            (revisionRaw !== null && typeof revisionRaw !== 'string')) return null;
    let storedPolicy;
    if (policyRaw === null) {
        storedPolicy = policyNormalise(null);
    } else if (typeof policyRaw !== 'string' || policyRaw.length === 0 || policyRaw.length > 4096) {
        return null;
    }
    try {
        if (policyRaw !== null) {
            const parsed = parseJson(policyRaw);
            const candidate = snapshotExactPolicy(parsed);
            if (!candidate) return null;
            const normalized = policyNormalise(candidate);
            if (!samePolicy(candidate, normalized)) return null;
            storedPolicy = normalized;
        }
    } catch {
        return null;
    }
    return freezeIntrinsic({
        policyRaw,
        installationDigestRaw,
        receiptRaw,
        revisionRaw,
        storedPolicy,
    });
};

const sameTuple = (left, right) => left && right &&
    left.policyRaw === right.policyRaw &&
    left.installationDigestRaw === right.installationDigestRaw &&
    left.receiptRaw === right.receiptRaw &&
    left.revisionRaw === right.revisionRaw;

const result = (subtitle, audio, reason, provenance = null) => freezeIntrinsic({
    subtitle,
    audio,
    reason,
    provenance,
});

export function readPlayerSubtitleAutomation(input = {}) {
    const request = snapshotRequest(input);
    if (!request) {
        return result(false, false, 'installation_preference_unverified');
    }
    const { storage, options } = request;
    const candidate = snapshotExactPolicy(options);
    if (!candidate) {
        return result(false, false, 'installation_preference_unverified');
    }
    const normalized = policyNormalise(candidate);
    if (!samePolicy(candidate, normalized)) {
        return result(false, false, 'installation_preference_unverified');
    }
    const before = readPlayerStoredTuple(storage);
    if (!before || !samePolicy(before.storedPolicy, normalized)) {
        return result(false, false, 'installation_preference_unverified');
    }
    if (normalized.mode === 'stremio') {
        const after = readPlayerStoredTuple(storage);
        return sameTuple(before, after) && samePolicy(after.storedPolicy, normalized) ?
            result(true, false, 'stremio_selected')
            :
            result(false, false, 'installation_preference_unverified');
    }
    if (normalized.mode === 'off') {
        const after = readPlayerStoredTuple(storage);
        return sameTuple(before, after) && samePolicy(after.storedPolicy, normalized) ?
            result(true, false, 'subtitles_disabled')
            :
            result(false, false, 'installation_preference_unverified');
    }

    let provenance;
    try {
        provenance = loadStoredPreference({
            storage,
            sessionPreference: {
                enabled: true,
                language: normalized.subtitleLanguages[0],
            },
            globalLanguage: null,
        });
    } catch {
        provenance = null;
    }
    const after = readPlayerStoredTuple(storage);
    return provenance && sameTuple(before, after) && samePolicy(after.storedPolicy, normalized) ?
        result(true, true, 'installation_preference_verified', provenance)
        :
        result(false, false, 'installation_preference_unverified');
}

