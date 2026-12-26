import policy from '../enhancedSubtitlePolicy.js';
import {
    INSTALLATION_DIGEST_KEY,
    PREFERENCE_RECEIPT_KEY,
    PREFERENCE_REVISION_KEY,
    loadStoredPreference,
    recordExplicitLocalChoice,
} from './preference-store.mjs';

const POLICY_KEYS = [
    'mode', 'understoodLanguages', 'subtitleLanguages', 'preferUnderstoodAudio',
    'unknownAudio', 'suspectedPictureSubtitles', 'allowHearingImpaired',
    'allowForcedOnly', 'forcedTranslationsForUnderstoodAudio',
];
const EVENT_KEYS = ['surface', 'control', 'value'];
const REQUEST_KEYS = [
    'storage', 'randomBytes', 'currentOptions', 'nextOptions', 'localChoiceEvent',
];
const objectFreezeIntrinsic = Object.freeze;
const objectDefinePropertyIntrinsic = Object.defineProperty.bind(Object);
const objectGetOwnPropertyDescriptorsIntrinsic = Object.getOwnPropertyDescriptors;
const objectGetPrototypeOfIntrinsic = Object.getPrototypeOf;
const reflectOwnKeysIntrinsic = Reflect.ownKeys;
const arrayIsArrayIntrinsic = Array.isArray;
const numberIsSafeIntegerIntrinsic = Number.isSafeInteger;
const objectHasOwnIntrinsic = Object.hasOwn;
const arrayMapIntrinsic = Function.prototype.call.bind(Array.prototype.map);
const arraySomeIntrinsic = Function.prototype.call.bind(Array.prototype.some);
const arrayEveryIntrinsic = Function.prototype.call.bind(Array.prototype.every);
const regExpTestIntrinsic = Function.prototype.call.bind(RegExp.prototype.test);
const setHasIntrinsic = Function.prototype.call.bind(Set.prototype.has);
const MapConstructor = Map;
const mapGetIntrinsic = Function.prototype.call.bind(Map.prototype.get);
const mapHasIntrinsic = Function.prototype.call.bind(Map.prototype.has);
const mapSetIntrinsic = Function.prototype.call.bind(Map.prototype.set);
const mapFrom = (entries) => {
    const map = new MapConstructor();
    let index = 0;
    while (index < entries.length) {
        const entry = entries[index];
        mapSetIntrinsic(map, entry[0], entry[1]);
        index += 1;
    }
    return map;
};
const mapGet = (map, key) => mapGetIntrinsic(map, key);
const mapHas = (map, key) => mapHasIntrinsic(map, key);
const jsonParseIntrinsic = JSON.parse;
const jsonStringifyIntrinsic = JSON.stringify;
const policyNormaliseIntrinsic = policy.normalise.bind(policy);
const policyStorageKey = policy.STORAGE_KEY;
const MODES = new Set(['smart', 'off', 'on', 'stremio']);
const ARRAY_INDEX_SHAPE = /^(0|[1-9][0-9]*)$/;
const PRIMARY_LANGUAGE_SHAPE = /^[a-z]{2,3}$/;
const appendSnapshotValue = (values, value) => {
    objectDefinePropertyIntrinsic(values, values.length, {
        configurable: true,
        enumerable: true,
        value,
        writable: true,
    });
};
const CONTROLS = objectFreezeIntrinsic({
    'automatic-mode': 'mode',
    'understood-primary': 'understoodLanguages',
    'understood-secondary': 'understoodLanguages',
    'subtitle-primary': 'subtitleLanguages',
    'subtitle-secondary': 'subtitleLanguages',
    'prefer-understood-audio': 'preferUnderstoodAudio',
    'unknown-audio': 'unknownAudio',
    'picture-subtitles': 'suspectedPictureSubtitles',
    'hearing-impaired': 'allowHearingImpaired',
    'forced-only': 'allowForcedOnly',
    'forced-translations': 'forcedTranslationsForUnderstoodAudio',
});
const own = (value, key) => Boolean(value && objectHasOwnIntrinsic(value, key));
const hasKey = (keys, candidate) => {
    let index = 0;
    while (index < keys.length) {
        if (keys[index] === candidate) return true;
        index += 1;
    }
    return false;
};
const dataRecord = (value, keys) => {
    try {
        if (!value || typeof value !== 'object' || arrayIsArrayIntrinsic(value)) return null;
        const prototype = objectGetPrototypeOfIntrinsic(value);
        if (prototype !== Object.prototype && prototype !== null) return null;
        const descriptors = objectGetOwnPropertyDescriptorsIntrinsic(value);
        const actual = reflectOwnKeysIntrinsic(descriptors);
        if (actual.length !== keys.length) return null;
        let index = 0;
        while (index < actual.length) {
            const key = actual[index];
            if (typeof key !== 'string' || !hasKey(keys, key) ||
                    !descriptors[key].enumerable || !own(descriptors[key], 'value')) return null;
            index += 1;
        }
        const record = {};
        index = 0;
        while (index < keys.length) {
            const key = keys[index];
            if (!own(descriptors, key)) return null;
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
const dataLanguageList = (value) => {
    try {
        if (!arrayIsArrayIntrinsic(value) || objectGetPrototypeOfIntrinsic(value) !== Array.prototype) return null;
        const descriptors = objectGetOwnPropertyDescriptorsIntrinsic(value);
        const keys = reflectOwnKeysIntrinsic(descriptors);
        const length = descriptors.length;
        if (!length || !own(length, 'value') || !numberIsSafeIntegerIntrinsic(length.value) ||
                length.value < 1 || length.value > 4 || keys.length !== length.value + 1) return null;
        let keyIndex = 0;
        while (keyIndex < keys.length) {
            const key = keys[keyIndex];
            if (typeof key !== 'string' ||
                    (key !== 'length' &&
                    !regExpTestIntrinsic(ARRAY_INDEX_SHAPE, key))) return null;
            keyIndex += 1;
        }
        const result = [];
        for (let index = 0; index < length.value; index += 1) {
            const descriptor = descriptors[String(index)];
            if (!descriptor || !descriptor.enumerable || !own(descriptor, 'value') ||
                    typeof descriptor.value !== 'string' ||
                    !regExpTestIntrinsic(PRIMARY_LANGUAGE_SHAPE, descriptor.value)) return null;
            appendSnapshotValue(result, descriptor.value);
        }
        return objectFreezeIntrinsic(result);
    } catch {
        return null;
    }
};
const snapshotOptions = (value) => {
    const record = dataRecord(value, POLICY_KEYS);
    if (!record) return null;
    const understoodLanguages = dataLanguageList(record.understoodLanguages);
    const subtitleLanguages = dataLanguageList(record.subtitleLanguages);
    if (!understoodLanguages || !subtitleLanguages) return null;
    return objectFreezeIntrinsic({ ...record, understoodLanguages, subtitleLanguages });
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
const same = (left, right) => jsonStringifyIntrinsic(left) === jsonStringifyIntrinsic(right);
const optionValue = (options, control) => {
    switch (control) {
        case 'automatic-mode': return options.mode;
        case 'understood-primary': return options.understoodLanguages[0] || null;
        case 'understood-secondary': return options.understoodLanguages[1] || null;
        case 'subtitle-primary': return options.subtitleLanguages[0] || null;
        case 'subtitle-secondary': return options.subtitleLanguages[1] || null;
        case 'prefer-understood-audio': return options.preferUnderstoodAudio;
        case 'unknown-audio': return options.unknownAudio;
        case 'picture-subtitles': return options.suspectedPictureSubtitles;
        case 'hearing-impaired': return options.allowHearingImpaired;
        case 'forced-only': return options.allowForcedOnly;
        case 'forced-translations': return options.forcedTranslationsForUnderstoodAudio;
        default: return undefined;
    }
};
const validOptions = (value) => {
    if (!value || !setHasIntrinsic(MODES, value.mode)) return false;
    return typeof value.preferUnderstoodAudio === 'boolean' &&
        (value.unknownAudio === 'off' || value.unknownAudio === 'subtitles') &&
        (value.suspectedPictureSubtitles === 'hold' || value.suspectedPictureSubtitles === 'ignore') &&
        typeof value.allowHearingImpaired === 'boolean' &&
        typeof value.allowForcedOnly === 'boolean' &&
        typeof value.forcedTranslationsForUnderstoodAudio === 'boolean';
};
const onlyControlChanged = (before, after, control) => {
    const field = CONTROLS[control];
    if (!field) return false;
    let index = 0;
    while (index < POLICY_KEYS.length) {
        const key = POLICY_KEYS[index];
        if (key !== field && !same(before[key], after[key])) return false;
        index += 1;
    }
    return true;
};
const parseStoredOptions = (raw) => {
    if (raw === null) return policyNormaliseIntrinsic(null);
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > 4096) return null;
    try {
        const parsed = jsonParseIntrinsic(raw);
        return validOptions(parsed) && same(policyNormaliseIntrinsic(parsed), parsed) ? parsed : null;
    } catch {
        return null;
    }
};
// Rollback owns only exact values written by this transaction. Any unknown
// policy, identity or receipt drift belongs to another browser context and
// must be preserved rather than replaced with a stale snapshot.
const restore = (storage, snapshots, transactionWrites = []) => {
    try {
        const originals = mapFrom(snapshots);
        const written = mapFrom(transactionWrites);
        const current = arrayMapIntrinsic(snapshots, (entry) => [entry[0], safeGet(storage, entry[0])]);
        if (arraySomeIntrinsic(current, (entry) => entry[1] === undefined) ||
                arraySomeIntrinsic(current, (entry) => {
                    const key = entry[0];
                    const raw = entry[1];
                    return raw !== mapGet(originals, key) &&
                        (!mapHas(written, key) || raw !== mapGet(written, key));
                })) return false;
        let index = 0;
        while (index < snapshots.length) {
            const entry = snapshots[index];
            const key = entry[0];
            const raw = entry[1];
            if (raw === null) storage.removeItem(key);
            else storage.setItem(key, raw);
            index += 1;
        }
        return arrayEveryIntrinsic(snapshots, (entry) => safeGet(storage, entry[0]) === entry[1]);
    } catch {
        return false;
    }
};
const rejected = (rollbackVerified = true) => objectFreezeIntrinsic({
    ok: false,
    provenance: null,
    rollbackVerified,
});

export function commitSubtitleSettingsChoice(input = {}) {
    const request = dataRecord(input, REQUEST_KEYS);
    if (!request) return rejected();
    const {
        storage, randomBytes, currentOptions, nextOptions, localChoiceEvent,
    } = request;
    const current = snapshotOptions(currentOptions);
    const next = snapshotOptions(nextOptions);
    const event = dataRecord(localChoiceEvent, EVENT_KEYS);
    if (!hasStorage(storage) || !validOptions(current) || !validOptions(next) || !event ||
            event.surface !== 'subtitle-settings' ||
            !objectHasOwnIntrinsic(CONTROLS, event.control) ||
            !onlyControlChanged(current, next, event.control) ||
            !same(optionValue(next, event.control), event.value)) {
        return rejected();
    }

    const keys = [
        policyStorageKey, INSTALLATION_DIGEST_KEY,
        PREFERENCE_RECEIPT_KEY, PREFERENCE_REVISION_KEY,
    ];
    const snapshots = arrayMapIntrinsic(keys, (key) => [key, safeGet(storage, key)]);
    if (arraySomeIntrinsic(snapshots, (entry) => entry[1] === undefined)) return rejected();
    const storedOptions = parseStoredOptions(snapshots[0][1]);
    if (!storedOptions || !same(storedOptions, current) ||
            !arrayEveryIntrinsic(snapshots, (entry) => safeGet(storage, entry[0]) === entry[1])) {
        return rejected();
    }
    const normalized = policyNormaliseIntrinsic(next);
    if (!same(normalized, next)) return rejected();
    const policyRaw = jsonStringifyIntrinsic(normalized);
    const policyWrite = [[policyStorageKey, policyRaw]];
    const fail = (writes = policyWrite) => rejected(restore(storage, snapshots, writes));
    const readTuple = () => arrayMapIntrinsic(keys, (key) => [key, safeGet(storage, key)]);
    const tupleMatches = (tuple, expected) => arrayEveryIntrinsic(tuple, (entry) => {
        const key = entry[0];
        const raw = entry[1];
        return raw !== undefined && mapHas(expected, key) && raw === mapGet(expected, key);
    });
    const priorProvenance = current.mode === 'smart' || current.mode === 'on' ?
        loadStoredPreference({
            storage,
            sessionPreference: {
                enabled: true,
                language: current.subtitleLanguages[0],
            },
            globalLanguage: null,
        })
        : null;
    const snapshotTuple = mapFrom(snapshots);
    if (!tupleMatches(readTuple(), snapshotTuple)) return rejected();

    try {
        storage.setItem(policyStorageKey, policyRaw);
    } catch {
        return fail();
    }
    const policyReadback = safeGet(storage, policyStorageKey);
    if (policyReadback !== policyRaw) {
        return fail();
    }

    if (next.mode === 'off' || next.mode === 'stremio') {
        const transactionWrites = [
            [policyStorageKey, policyRaw],
            [PREFERENCE_RECEIPT_KEY, null],
            [PREFERENCE_REVISION_KEY, null],
        ];
        try {
            storage.removeItem(PREFERENCE_RECEIPT_KEY);
            const receiptRemoved = mapFrom([
                [policyStorageKey, policyRaw],
                [INSTALLATION_DIGEST_KEY, snapshots[1][1]],
                [PREFERENCE_RECEIPT_KEY, null],
                [PREFERENCE_REVISION_KEY, snapshots[3][1]],
            ]);
            // Removing receipt and revision is not atomic in Web Storage. Refuse
            // the second removal if another context committed a new generation
            // after this transaction removed the old receipt.
            if (!tupleMatches(readTuple(), receiptRemoved)) {
                return fail(transactionWrites);
            }
            storage.removeItem(PREFERENCE_REVISION_KEY);
        } catch {
            return fail(transactionWrites);
        }
        const expected = mapFrom([
            [policyStorageKey, policyRaw],
            [INSTALLATION_DIGEST_KEY, snapshots[1][1]],
            [PREFERENCE_RECEIPT_KEY, null],
            [PREFERENCE_REVISION_KEY, null],
        ]);
        if (!tupleMatches(readTuple(), expected) || !tupleMatches(readTuple(), expected)) {
            return fail(transactionWrites);
        }
        return objectFreezeIntrinsic({ ok: true, provenance: null, rollbackVerified: true });
    }

    // A change to a subsidiary subtitle setting is not consent to turn the
    // automatic feature on. It may refresh an already verified local choice,
    // but only the automatic-mode control can originate that choice.
    if (event.control !== 'automatic-mode' && !priorProvenance) {
        const expected = mapFrom([
            [policyStorageKey, policyRaw],
            [INSTALLATION_DIGEST_KEY, snapshots[1][1]],
            [PREFERENCE_RECEIPT_KEY, snapshots[2][1]],
            [PREFERENCE_REVISION_KEY, snapshots[3][1]],
        ]);
        if (!tupleMatches(readTuple(), expected) || !tupleMatches(readTuple(), expected)) {
            return fail();
        }
        return objectFreezeIntrinsic({ ok: true, provenance: null, rollbackVerified: true });
    }

    const language = next.subtitleLanguages[0];
    const provenance = recordExplicitLocalChoice({
        storage,
        randomBytes,
        sessionPreference: { enabled: true, language },
        globalLanguage: null,
        surface: 'subtitle-settings',
    });
    if (!provenance) return fail();

    const receiptRaw = jsonStringifyIntrinsic({
        schemaVersion: 1,
        scope: 'installation-local',
        receipt: {
            schemaVersion: 1,
            kind: 'explicit-local-choice',
            installationDigest: provenance.installationDigest,
            preferenceRevision: provenance.preferenceRevision,
            surface: 'subtitle-settings',
            choice: 'enabled',
            binding: provenance.binding,
        },
    });
    const transactionWrites = [
        [policyStorageKey, policyRaw],
        [INSTALLATION_DIGEST_KEY, provenance.installationDigest],
        [PREFERENCE_RECEIPT_KEY, receiptRaw],
        [PREFERENCE_REVISION_KEY, String(provenance.preferenceRevision)],
    ];
    const expected = mapFrom(transactionWrites);
    if (!tupleMatches(readTuple(), expected)) return fail(transactionWrites);
    const reloaded = loadStoredPreference({
        storage,
        sessionPreference: { enabled: true, language },
        globalLanguage: null,
    });
    if (!same(reloaded, provenance) || !tupleMatches(readTuple(), expected)) {
        return fail(transactionWrites);
    }
    return objectFreezeIntrinsic({ ok: true, provenance, rollbackVerified: true });
}

