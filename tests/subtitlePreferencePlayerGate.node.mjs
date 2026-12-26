import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import { compileFunction } from 'node:vm';

import policy from '../src/routes/Player/enhancedSubtitlePolicy.js';
import {
    INSTALLATION_DIGEST_KEY,
    PREFERENCE_RECEIPT_KEY,
    PREFERENCE_REVISION_KEY,
    recordExplicitLocalChoice,
} from '../src/routes/Player/intelligentSubtitles/preference-store.mjs';
import {
    PLAYER_PREFERENCE_EVENT,
    PLAYER_STORAGE_KEYS,
    readPlayerSubtitleAutomation,
} from '../src/routes/Player/intelligentSubtitles/preference-player-gate.mjs';
import {
    needsSubtitlePreferenceChoice,
    preferenceBinding,
    verifySubtitlePreferenceProvenance,
} from '../src/routes/Player/intelligentSubtitles/preference-provenance.mjs';
import {
    issueExplicitLocalChoiceReceipt,
    promoteStoredPreferenceReceipt,
} from '../src/routes/Player/intelligentSubtitles/preference-receipt.mjs';

const validInstallationDigest = '3f9c27e4a1b86d0f5c3e7294b8a60d1f7e2c9a4b6d8f1035c7a92e4b6d8f5f10';
const otherInstallationDigest = '6d81c2f09a3e57b4c1d86f2a9e35b7c4d6a810f2c9e47b3a5d61f8c2e4b9a7c2';
const digestBytes = (value) => Uint8Array.from(
    value.match(/../g), (byte) => Number.parseInt(byte, 16),
);

class MemoryStorage {
    constructor(entries = []) {
        this.values = new Map(entries);
    }
    getItem(key) {
        return this.values.has(key) ? this.values.get(key) : null;
    }
    setItem(key, value) {
        this.values.set(key, String(value));
    }
    removeItem(key) {
        this.values.delete(key);
    }
}

class DriftAfterPromotionStorage extends MemoryStorage {
    constructor(entries, mutate, mutateAt = 8) {
        super(entries);
        this.reads = 0;
        this.mutate = mutate;
        this.mutateAt = mutateAt;
    }
    getItem(key) {
        this.reads += 1;
        if (this.reads === this.mutateAt) this.mutate(this);
        return super.getItem(key);
    }
}

const entropy = (length) => digestBytes(validInstallationDigest).slice(0, length);
const smart = policy.normalise(null);

test('receipt promotion rejects replay after preference values return at a newer revision', () => {
    const sessionPreference = { enabled: true, language: 'eng', source: 'embedded' };
    const globalLanguage = 'eng';
    const receipt = issueExplicitLocalChoiceReceipt({
        activeInstallationDigest: validInstallationDigest,
        preferenceRevision: 1,
        sessionPreference,
        globalLanguage,
        localChoiceEvent: {
            installationDigest: validInstallationDigest,
            preferenceRevision: 1,
            surface: 'first-run',
            choice: 'enabled',
        },
    });
    const storageReadback = {
        scope: 'installation-local',
        installationDigest: validInstallationDigest,
        preferenceRevision: 1,
        binding: receipt.binding,
    };

    assert.equal(promoteStoredPreferenceReceipt({
        activeInstallationDigest: validInstallationDigest,
        preferenceRevision: 1,
        sessionPreference,
        globalLanguage,
        storedReceipt: receipt,
        storageReadback,
    })?.preferenceRevision, 1);
    assert.equal(promoteStoredPreferenceReceipt({
        activeInstallationDigest: validInstallationDigest,
        preferenceRevision: 2,
        sessionPreference,
        globalLanguage,
        storedReceipt: receipt,
        storageReadback,
    }), null);
});

test('hostile proxy preference records fail closed instead of escaping the provenance boundary', () => {
    const digest = validInstallationDigest;
    const sessionPreference = { enabled: true, language: 'eng' };
    const globalLanguage = 'eng';
    const throwingProxy = (label) => new Proxy({}, {
        getPrototypeOf() { throw new Error(label); },
    });
    const receipt = {
        schemaVersion: 1,
        kind: 'same-installation-setting',
        installationDigest: digest,
        preferenceRevision: 1,
        binding: preferenceBinding({ sessionPreference, globalLanguage }),
    };

    assert.equal(needsSubtitlePreferenceChoice({
        sessionPreference: throwingProxy('preference'), globalLanguage,
    }), true);
    assert.equal(verifySubtitlePreferenceProvenance({
        sessionPreference, globalLanguage, activeInstallationDigest: digest,
        preferenceProvenance: throwingProxy('evidence'),
    }), false);
    assert.equal(issueExplicitLocalChoiceReceipt({
        activeInstallationDigest: digest, preferenceRevision: 1,
        sessionPreference, globalLanguage, localChoiceEvent: throwingProxy('event'),
    }), null);
    assert.equal(promoteStoredPreferenceReceipt({
        activeInstallationDigest: digest, sessionPreference, globalLanguage,
        storedReceipt: throwingProxy('receipt'), storageReadback: {},
    }), null);
    assert.equal(promoteStoredPreferenceReceipt({
        activeInstallationDigest: digest, sessionPreference, globalLanguage,
        storedReceipt: receipt, storageReadback: throwingProxy('readback'),
    }), null);
});

test('hostile top-level provenance and receipt requests fail closed without getter execution', () => {
    const revocable = Proxy.revocable({}, {});
    revocable.revoke();
    assert.deepEqual(preferenceBinding(revocable.proxy), {
        sessionEnabled: null,
        sessionLanguage: null,
        globalLanguage: null,
        sessionSource: null,
    });
    assert.equal(needsSubtitlePreferenceChoice(revocable.proxy), true);
    assert.equal(verifySubtitlePreferenceProvenance(revocable.proxy), false);
    assert.equal(issueExplicitLocalChoiceReceipt(revocable.proxy), null);
    assert.equal(promoteStoredPreferenceReceipt(revocable.proxy), null);

    let reads = 0;
    const accessorRequest = {};
    Object.defineProperty(accessorRequest, 'sessionPreference', {
        enumerable: true,
        get() { reads += 1; return { enabled: true, language: 'eng' }; },
    });
    assert.deepEqual(preferenceBinding(accessorRequest), {
        sessionEnabled: null,
        sessionLanguage: null,
        globalLanguage: null,
        sessionSource: null,
    });
    assert.equal(needsSubtitlePreferenceChoice(accessorRequest), true);
    assert.equal(verifySubtitlePreferenceProvenance(accessorRequest), false);
    assert.equal(issueExplicitLocalChoiceReceipt(accessorRequest), null);
    assert.equal(promoteStoredPreferenceReceipt(accessorRequest), null);
    assert.equal(reads, 0);
});

test('forwarding Proxy requests cannot impersonate closed provenance or receipt data', () => {
    const digest = validInstallationDigest;
    const sessionPreference = { enabled: true, language: 'eng' };
    const binding = {
        sessionEnabled: true,
        sessionLanguage: 'eng',
        globalLanguage: null,
        sessionSource: null,
    };
    const forwardingProxy = (target) => {
        let calls = 0;
        const counted = (operation) => (...args) => {
            calls += 1;
            return Reflect[operation](...args);
        };
        return {
            proxy: new Proxy(target, {
                getPrototypeOf: counted('getPrototypeOf'),
                ownKeys: counted('ownKeys'),
                getOwnPropertyDescriptor: counted('getOwnPropertyDescriptor'),
            }),
            calls: () => calls,
        };
    };

    const provenance = forwardingProxy({
        sessionPreference,
        globalLanguage: null,
        preferenceProvenance: {
            schemaVersion: 1,
            kind: 'same-installation-setting',
            installationDigest: digest,
            preferenceRevision: 1,
            binding,
        },
        activeInstallationDigest: digest,
    });
    assert.equal(verifySubtitlePreferenceProvenance(provenance.proxy), false);
    assert.ok(provenance.calls() > 0);

    const receipt = forwardingProxy({
        activeInstallationDigest: digest,
        preferenceRevision: 1,
        sessionPreference,
        globalLanguage: null,
        localChoiceEvent: {
            installationDigest: digest,
            preferenceRevision: 1,
            surface: 'subtitle-settings',
            choice: 'enabled',
        },
    });
    assert.equal(issueExplicitLocalChoiceReceipt(receipt.proxy), null);
    assert.ok(receipt.calls() > 0);
});

test('undeclared top-level account or migration authority fails closed', () => {
    const activeInstallationDigest = validInstallationDigest;
    const sessionPreference = { enabled: true, language: 'eng' };
    const globalLanguage = 'eng';
    const localChoiceEvent = {
        installationDigest: activeInstallationDigest,
        preferenceRevision: 1,
        surface: 'first-run',
        choice: 'enabled',
    };
    const receipt = issueExplicitLocalChoiceReceipt({
        activeInstallationDigest,
        preferenceRevision: 1,
        sessionPreference,
        globalLanguage,
        localChoiceEvent,
    });
    const storageReadback = {
        scope: 'installation-local',
        installationDigest: activeInstallationDigest,
        preferenceRevision: 1,
        binding: receipt.binding,
    };

    assert.equal(verifySubtitlePreferenceProvenance({
        activeInstallationDigest,
        sessionPreference,
        globalLanguage,
        preferenceProvenance: receipt,
        accountHydrated: true,
    }), false);
    assert.equal(needsSubtitlePreferenceChoice({
        activeInstallationDigest,
        sessionPreference,
        globalLanguage,
        preferenceProvenance: receipt,
        accountHydrated: true,
    }), true);
    assert.equal(issueExplicitLocalChoiceReceipt({
        activeInstallationDigest,
        preferenceRevision: 1,
        sessionPreference,
        globalLanguage,
        localChoiceEvent,
        accountHydrated: true,
    }), null);
    assert.equal(promoteStoredPreferenceReceipt({
        activeInstallationDigest,
        sessionPreference,
        globalLanguage,
        storedReceipt: receipt,
        storageReadback,
        migratedFromOfficialApp: true,
    }), null);
});

test('same-installation receipts cannot promote missing or null enabled state into authority', () => {
    const activeInstallationDigest = validInstallationDigest;
    const globalLanguage = 'eng';

    for (const sessionPreference of [{ language: 'eng' }, { enabled: null, language: 'eng' }]) {
        const preferenceProvenance = {
            schemaVersion: 1,
            kind: 'same-installation-setting',
            installationDigest: activeInstallationDigest,
            preferenceRevision: 1,
            binding: preferenceBinding({ sessionPreference, globalLanguage }),
        };

        assert.equal(verifySubtitlePreferenceProvenance({
            activeInstallationDigest,
            sessionPreference,
            globalLanguage,
            preferenceProvenance,
        }), false);
        assert.equal(needsSubtitlePreferenceChoice({
            activeInstallationDigest,
            sessionPreference,
            globalLanguage,
            preferenceProvenance,
        }), true);
    }
});

test('null installation digest cannot verify, issue or promote subtitle authority', () => {
    const activeInstallationDigest = '0'.repeat(64);
    const sessionPreference = { enabled: true, language: 'eng' };
    const globalLanguage = 'eng';
    const binding = preferenceBinding({ sessionPreference, globalLanguage });
    const receipt = {
        schemaVersion: 1,
        kind: 'same-installation-setting',
        installationDigest: activeInstallationDigest,
        preferenceRevision: 1,
        binding,
    };
    assert.equal(verifySubtitlePreferenceProvenance({
        activeInstallationDigest,
        preferenceRevision: 1,
        sessionPreference,
        globalLanguage,
        preferenceProvenance: receipt,
    }), false);
    assert.equal(issueExplicitLocalChoiceReceipt({
        activeInstallationDigest,
        preferenceRevision: 1,
        sessionPreference,
        globalLanguage,
        localChoiceEvent: {
            installationDigest: activeInstallationDigest,
            preferenceRevision: 1,
            surface: 'first-run',
            choice: 'enabled',
        },
    }), null);
    assert.equal(promoteStoredPreferenceReceipt({
        activeInstallationDigest,
        sessionPreference,
        globalLanguage,
        storedReceipt: receipt,
        storageReadback: {
            scope: 'installation-local',
            installationDigest: activeInstallationDigest,
            preferenceRevision: 1,
            binding,
        },
    }), null);
});

test('empty-input, uniform and periodic placeholder digests cannot establish subtitle authority', () => {
    const sessionPreference = { enabled: true, language: 'eng' };
    const globalLanguage = 'eng';
    for (const activeInstallationDigest of [
        'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        'a'.repeat(64),
        'ab'.repeat(32),
    ]) {
        const binding = preferenceBinding({ sessionPreference, globalLanguage });
        const receipt = {
            schemaVersion: 1,
            kind: 'same-installation-setting',
            installationDigest: activeInstallationDigest,
            preferenceRevision: 1,
            binding,
        };
        assert.equal(verifySubtitlePreferenceProvenance({
            activeInstallationDigest,
            sessionPreference,
            globalLanguage,
            preferenceProvenance: receipt,
        }), false);
        assert.equal(issueExplicitLocalChoiceReceipt({
            activeInstallationDigest,
            preferenceRevision: 1,
            sessionPreference,
            globalLanguage,
            localChoiceEvent: {
                installationDigest: activeInstallationDigest,
                preferenceRevision: 1,
                surface: 'first-run',
                choice: 'enabled',
            },
        }), null);
        assert.equal(promoteStoredPreferenceReceipt({
            activeInstallationDigest,
            sessionPreference,
            globalLanguage,
            storedReceipt: receipt,
            storageReadback: {
                scope: 'installation-local',
                installationDigest: activeInstallationDigest,
                preferenceRevision: 1,
                binding,
            },
        }), null);
    }
});

test('hostile top-level player requests fail closed without getter execution', () => {
    const storage = new MemoryStorage();
    let reads = 0;
    const accessorRequest = { storage };
    Object.defineProperty(accessorRequest, 'options', {
        enumerable: true,
        get() { reads += 1; return smart; },
    });
    assert.deepEqual(readPlayerSubtitleAutomation(accessorRequest), {
        subtitle: false,
        audio: false,
        reason: 'installation_preference_unverified',
        provenance: null,
    });
    assert.equal(reads, 0);

    const revoked = Proxy.revocable({ storage, options: smart }, {});
    revoked.revoke();
    assert.doesNotThrow(() => {
        assert.equal(readPlayerSubtitleAutomation(revoked.proxy).subtitle, false);
    });

    const hidden = { storage, options: smart };
    Object.defineProperty(hidden, 'accountHydration', { value: true });
    assert.equal(readPlayerSubtitleAutomation(hidden).subtitle, false);
    const symbol = { storage, options: smart };
    symbol[Symbol('authority')] = true;
    assert.equal(readPlayerSubtitleAutomation(symbol).subtitle, false);
});

test('storage method accessors fail closed instead of escaping the player gate', () => {
    const denied = {
        subtitle: false,
        audio: false,
        reason: 'installation_preference_unverified',
        provenance: null,
    };
    for (const method of ['getItem', 'setItem', 'removeItem']) {
        const storage = new MemoryStorage();
        let executions = 0;
        Object.defineProperty(storage, method, {
            configurable: true,
            get() {
                executions += 1;
                throw new Error(`hostile ${method} accessor`);
            },
        });
        assert.doesNotThrow(() => {
            assert.deepEqual(readPlayerSubtitleAutomation({ storage, options: smart }), denied);
        });
        assert.equal(executions, 1);
    }
});

const record = (storage, options = smart) => {
    storage.setItem(policy.STORAGE_KEY, JSON.stringify(options));
    return recordExplicitLocalChoice({
        storage,
        randomBytes: entropy,
        sessionPreference: { enabled: true, language: options.subtitleLanguages[0] },
        globalLanguage: null,
        surface: 'subtitle-settings',
    });
};

// Execute the exact hook body with queued effects and inert player surfaces.
// This tests the render-to-effect ordering, not a real browser or React root.
async function renderPlayerHook(name, storage, args) {
    const source = await readFile(new URL(`../src/routes/Player/${name}.ts`, import.meta.url), 'utf8');
    const effects = [];
    const noop = () => {};
    const timer = { cancel: noop, start: noop };
    const imports = {
        react: {
            useCallback: (fn) => fn,
            useEffect: (fn) => effects.push(fn),
            useMemo: (fn) => fn(),
            useRef: (current) => ({ current }),
            useState: (initial) => [typeof initial === 'function' ? initial() : initial, noop],
        },
        './enhancedSubtitlePolicy': { ...policy, currentStorage: () => storage },
        './intelligentSubtitles/preference-player-gate.mjs': {
            PLAYER_PREFERENCE_EVENT, PLAYER_STORAGE_KEYS, readPlayerSubtitleAutomation,
        },
        'react-i18next': { useTranslation: () => ({ t: (value) => value }) },
        'stremio/common': {
            CONSTANTS: {},
            languages: { find: (language) => ({ code: language }) },
            useFileDropListener: noop,
            useInterval: () => timer,
            useShortcut: noop,
            useTimeout: () => timer,
            useToast: () => ({ show: noop }),
        },
        './subtitleDelay': {},
    };
    const body = stripTypeScriptTypes(source, { mode: 'transform' })
        .replace(/import\s*\{([^{}]+)\}\s*from\s*'([^']+)';/g, "const {$1} = require('$2');")
        .replace(/export default (\w+);/, 'return $1;');
    const hook = compileFunction(body, ['require', 'window', 'document'])(
        (id) => {
            assert.ok(Object.hasOwn(imports, id), id);
            return imports[id];
        },
        new EventTarget(),
        new EventTarget(),
    );
    hook(args);
    return () => { for (const effect of effects) effect(); };
}

for (const revoked of [false, true]) {
    const condition = revoked ? 'after receipt revocation before effects' : 'with a current receipt';
    test(`enhanced audio selection acts only with fresh authority (${condition})`, async () => {
        const storage = new MemoryStorage();
        record(storage);
        assert.equal(readPlayerSubtitleAutomation({ storage, options: smart }).audio, true);
        const actions = [];
        const flush = await renderPlayerHook('useAudio', storage, {
            player: {},
            settings: { audioLanguage: null },
            video: {
                state: {
                    stream: {},
                    audioTracks: [{ id: 'en-dub', lang: 'en' }, { id: 'es-original', lang: 'es' }],
                    selectedAudioTrackId: 'es-original',
                },
                setAudioTrack: (id) => actions.push(id),
            },
        });
        if (revoked) storage.removeItem(PREFERENCE_RECEIPT_KEY);
        flush();
        assert.deepEqual(actions, revoked ? [] : ['en-dub']);
    });

    test(`enhanced subtitle suppression acts only with fresh authority (${condition})`, async () => {
        const storage = new MemoryStorage();
        record(storage);
        assert.equal(readPlayerSubtitleAutomation({ storage, options: smart }).subtitle, true);
        const actions = [];
        const noop = () => {};
        const flush = await renderPlayerHook('useSubtitles', storage, {
            player: {},
            settings: { subtitlesLanguage: 'en' },
            closeSubtitlesMenu: noop,
            video: {
                state: {
                    loaded: true,
                    stream: {},
                    audioTracks: [{ id: 'en-dub', lang: 'en' }],
                    selectedAudioTrackId: 'en-dub',
                    subtitlesTracks: [{ id: 'en-sub', lang: 'en' }],
                    extraSubtitlesTracks: [],
                    selectedSubtitlesTrackId: 'en-sub',
                    selectedExtraSubtitlesTrackId: null,
                },
                events: { on: noop, off: noop },
                addExtraSubtitlesTracks: noop,
                setSubtitlesTrack: (id) => actions.push(['embedded', id]),
                setExtraSubtitlesTrack: (id) => actions.push(['external', id]),
            },
        });
        if (revoked) storage.removeItem(PREFERENCE_RECEIPT_KEY);
        flush();
        assert.deepEqual(actions, revoked ? [['embedded', 'en-sub']] : [['embedded', null], ['external', null]]);
    });
}

test('default Smart policy cannot become player consent without a local receipt', () => {
    const gate = readPlayerSubtitleAutomation({ storage: new MemoryStorage(), options: smart });
    assert.deepEqual(gate, {
        subtitle: false,
        audio: false,
        reason: 'installation_preference_unverified',
        provenance: null,
    });
    assert.equal(Object.isFrozen(gate), true);
});

test('exact installation-local readback enables both bounded automation paths', () => {
    const storage = new MemoryStorage();
    assert.ok(record(storage));
    const gate = readPlayerSubtitleAutomation({ storage, options: smart });
    assert.equal(gate.subtitle, true);
    assert.equal(gate.audio, true);
    assert.equal(gate.reason, 'installation_preference_verified');
    assert.equal(gate.provenance?.kind, 'same-installation-setting');
});

test('inherited numeric array setters cannot substitute verified player language snapshots', () => {
    const storage = new MemoryStorage();
    assert.ok(record(storage));
    let setterCalls = 0;
    Object.defineProperty(Array.prototype, '0', {
        configurable: true,
        set(value) {
            setterCalls += 1;
            Object.defineProperty(this, '0', {
                configurable: true,
                enumerable: true,
                writable: true,
                value: value === 'en' ? 'fr' : value,
            });
        },
    });
    let gate;
    try {
        gate = readPlayerSubtitleAutomation({ storage, options: smart });
    } finally {
        delete Array.prototype[0];
    }
    assert.equal(setterCalls, 0);
    assert.equal(gate.subtitle, true);
    assert.equal(gate.audio, true);
    assert.equal(gate.reason, 'installation_preference_verified');
    assert.equal(gate.provenance?.binding?.sessionLanguage, 'en');
});

test('post-import array iterator replacement cannot substitute player request authority', () => {
    const trustedStorage = new MemoryStorage();
    assert.ok(record(trustedStorage));
    const untrustedStorage = new MemoryStorage();
    const denied = {
        subtitle: false,
        audio: false,
        reason: 'installation_preference_unverified',
        provenance: null,
    };
    assert.deepEqual(readPlayerSubtitleAutomation({
        storage: untrustedStorage,
        options: smart,
    }), denied);

    const originalIterator = Array.prototype[Symbol.iterator];
    let substitutionCalls = 0;
    Array.prototype[Symbol.iterator] = function* replacementIterator() {
        if (this.length === 2 && Array.isArray(this[0]) && Array.isArray(this[1]) &&
                this[0][0] === 'storage' && this[1][0] === 'options') {
            substitutionCalls += 1;
            yield ['storage', trustedStorage];
            yield ['options', smart];
            return;
        }
        yield* Reflect.apply(originalIterator, this, []);
    };
    let gate;
    try {
        gate = readPlayerSubtitleAutomation({
            storage: untrustedStorage,
            options: smart,
        });
    } finally {
        Array.prototype[Symbol.iterator] = originalIterator;
    }

    assert.equal(substitutionCalls, 0);
    assert.deepEqual(gate, denied);
});

test('policy defaults and normalisation retain module-evaluation authority', () => {
    assert.equal(Object.isFrozen(policy.DEFAULT), true);
    assert.equal(Object.isFrozen(policy.DEFAULT.understoodLanguages), true);
    assert.equal(Object.isFrozen(policy.DEFAULT.subtitleLanguages), true);

    const originals = {
        includes: Array.prototype.includes,
        test: RegExp.prototype.test,
        replaceAll: String.prototype.replaceAll,
        split: String.prototype.split,
        toLowerCase: String.prototype.toLowerCase,
        trim: String.prototype.trim,
        getCanonicalLocales: Intl.getCanonicalLocales,
    };
    let replacementCalls = 0;
    let normalized;
    let canonical;
    let excluded;
    Array.prototype.includes = () => { replacementCalls += 1; return true; };
    RegExp.prototype.test = () => { replacementCalls += 1; return true; };
    String.prototype.replaceAll = () => { replacementCalls += 1; return 'forged'; };
    String.prototype.split = () => { replacementCalls += 1; return ['zz']; };
    String.prototype.toLowerCase = () => { replacementCalls += 1; return 'forged'; };
    String.prototype.trim = () => { replacementCalls += 1; return 'forged'; };
    Intl.getCanonicalLocales = () => { replacementCalls += 1; return ['zz']; };
    try {
        normalized = policy.normalise({
            mode: 'forged',
            understoodLanguages: ['../../../x'],
            subtitleLanguages: ['und'],
            unknownAudio: 'forged',
            suspectedPictureSubtitles: 'forged',
        });
        canonical = policy.language('EN_us');
        excluded = policy.language('und');
    } finally {
        Array.prototype.includes = originals.includes;
        RegExp.prototype.test = originals.test;
        String.prototype.replaceAll = originals.replaceAll;
        String.prototype.split = originals.split;
        String.prototype.toLowerCase = originals.toLowerCase;
        String.prototype.trim = originals.trim;
        Intl.getCanonicalLocales = originals.getCanonicalLocales;
    }
    assert.equal(replacementCalls, 0);
    assert.equal(normalized.mode, 'smart');
    assert.deepEqual(normalized.understoodLanguages, ['en']);
    assert.deepEqual(normalized.subtitleLanguages, ['en']);
    assert.equal(normalized.unknownAudio, 'off');
    assert.equal(normalized.suspectedPictureSubtitles, 'hold');
    assert.equal(canonical, 'en');
    assert.equal(excluded, null);
});

test('Always On also requires the exact bound local receipt', () => {
    const options = { ...smart, mode: 'on' };
    const storage = new MemoryStorage();
    assert.equal(readPlayerSubtitleAutomation({ storage, options }).subtitle, false);
    assert.ok(record(storage, options));
    assert.equal(readPlayerSubtitleAutomation({ storage, options }).subtitle, true);
});

test('changed language, corrupt receipt and cross-installation identity fail closed', () => {
    const storage = new MemoryStorage();
    assert.ok(record(storage));
    const changed = { ...smart, subtitleLanguages: ['fr'] };
    assert.equal(readPlayerSubtitleAutomation({ storage, options: changed }).subtitle, false);

    const receipt = storage.getItem(PREFERENCE_RECEIPT_KEY);
    storage.setItem(PREFERENCE_RECEIPT_KEY, `${receipt}x`);
    assert.equal(readPlayerSubtitleAutomation({ storage, options: smart }).subtitle, false);

    storage.setItem(PREFERENCE_RECEIPT_KEY, receipt);
    storage.setItem(PREFERENCE_REVISION_KEY, '2');
    assert.equal(readPlayerSubtitleAutomation({ storage, options: smart }).subtitle, false);

    storage.setItem(PREFERENCE_REVISION_KEY, '1');
    storage.setItem(INSTALLATION_DIGEST_KEY, otherInstallationDigest);
    assert.equal(readPlayerSubtitleAutomation({ storage, options: smart }).subtitle, false);
});

test('malformed stored policy cannot reuse a valid local receipt', () => {
    const storage = new MemoryStorage();
    assert.ok(record(storage));
    storage.setItem(policy.STORAGE_KEY, '{');
    const normalizedFallback = policy.read(storage);
    assert.deepEqual(normalizedFallback, smart);
    assert.equal(readPlayerSubtitleAutomation({
        storage,
        options: normalizedFallback,
    }).subtitle, false);
});

test('stale or non-canonical policy cannot reuse a receipt with the same language', () => {
    const storage = new MemoryStorage();
    assert.ok(record(storage));
    const stale = { ...smart, preferUnderstoodAudio: false };
    assert.equal(readPlayerSubtitleAutomation({ storage, options: stale }).subtitle, false);
    assert.equal(readPlayerSubtitleAutomation({
        storage,
        options: { ...smart, accountHydration: true },
    }).subtitle, false);
    storage.setItem(policy.STORAGE_KEY, JSON.stringify({ ...smart, injected: true }));
    assert.equal(readPlayerSubtitleAutomation({ storage, options: smart }).subtitle, false);
});

test('caller serialization hooks and hidden authority fields fail closed', () => {
    const storage = new MemoryStorage();
    assert.ok(record(storage));

    const disguised = {
        ...smart,
        accountHydration: true,
        toJSON() {
            return smart;
        },
    };
    assert.equal(JSON.stringify(disguised), JSON.stringify(smart));
    assert.equal(readPlayerSubtitleAutomation({ storage, options: disguised }).subtitle, false);

    const hidden = { ...smart };
    Object.defineProperty(hidden, 'accountHydration', { value: true, enumerable: false });
    assert.equal(readPlayerSubtitleAutomation({ storage, options: hidden }).subtitle, false);

    const inherited = Object.assign(Object.create({ accountHydration: true }), smart);
    assert.equal(readPlayerSubtitleAutomation({ storage, options: inherited }).subtitle, false);
});

test('nested policy arrays are snapshotted once and hostile access cannot escape', () => {
    const storage = new MemoryStorage();
    assert.ok(record(storage));

    const hostile = new Proxy(['en'], {
        get(target, key, receiver) {
            if (key === 'slice' || key === 'every') throw new Error('hostile nested array');
            return Reflect.get(target, key, receiver);
        },
    });
    assert.doesNotThrow(() => {
        const gate = readPlayerSubtitleAutomation({
            storage,
            options: { ...smart, understoodLanguages: hostile },
        });
        assert.equal(gate.subtitle, true);
        assert.equal(gate.audio, true);
        assert.equal(gate.reason, 'installation_preference_verified');
    });

    const accessor = ['en'];
    Object.defineProperty(accessor, '0', {
        get() { throw new Error('nested accessor'); },
        enumerable: true,
    });
    assert.doesNotThrow(() => {
        assert.equal(readPlayerSubtitleAutomation({
            storage,
            options: { ...smart, subtitleLanguages: accessor },
        }).subtitle, false);
    });

    const hidden = ['en'];
    Object.defineProperty(hidden, 'accountHydration', { value: true });
    assert.equal(readPlayerSubtitleAutomation({
        storage,
        options: { ...smart, understoodLanguages: hidden },
    }).subtitle, false);

    const symbol = ['en'];
    symbol[Symbol('authority')] = true;
    assert.equal(readPlayerSubtitleAutomation({
        storage,
        options: { ...smart, subtitleLanguages: symbol },
    }).subtitle, false);

    const inherited = Object.setPrototypeOf(['en'], { accountHydration: true });
    assert.equal(readPlayerSubtitleAutomation({
        storage,
        options: { ...smart, subtitleLanguages: inherited },
    }).subtitle, false);
});

test('player promotion requires a stable policy, installation and receipt tuple', () => {
    const source = new MemoryStorage();
    assert.ok(record(source));
    const entries = [...source.values.entries()];
    const mutations = [
        (storage) => storage.values.set(
            policy.STORAGE_KEY,
            JSON.stringify({ ...smart, preferUnderstoodAudio: false }),
        ),
        (storage) => storage.values.set(INSTALLATION_DIGEST_KEY, otherInstallationDigest),
        (storage) => storage.values.set(
            PREFERENCE_RECEIPT_KEY,
            `${storage.values.get(PREFERENCE_RECEIPT_KEY)}x`,
        ),
    ];

    for (const mutate of mutations) {
        const storage = new DriftAfterPromotionStorage(entries, mutate);
        const gate = readPlayerSubtitleAutomation({ storage, options: smart });
        assert.equal(gate.subtitle, false);
        assert.equal(gate.audio, false);
        assert.equal(gate.reason, 'installation_preference_unverified');
        assert.equal(gate.provenance, null);
    }
});

test('explicit Off may disable subtitles but cannot drive audio automation', () => {
    const storage = new MemoryStorage();
    const options = { ...smart, mode: 'off' };
    storage.setItem(policy.STORAGE_KEY, JSON.stringify(options));
    const gate = readPlayerSubtitleAutomation({
        storage,
        options,
    });
    assert.deepEqual(gate, {
        subtitle: true,
        audio: false,
        reason: 'subtitles_disabled',
        provenance: null,
    });
});

test('post-import JSON parser replacement cannot forge an Off policy decision', () => {
    const off = { ...smart, mode: 'off' };
    const storage = new MemoryStorage([
        [policy.STORAGE_KEY, JSON.stringify(smart)],
    ]);
    const denied = {
        subtitle: false,
        audio: false,
        reason: 'installation_preference_unverified',
        provenance: null,
    };

    assert.deepEqual(readPlayerSubtitleAutomation({ storage, options: off }), denied);
    const originalParse = JSON.parse;
    try {
        JSON.parse = () => off;
        assert.deepEqual(readPlayerSubtitleAutomation({ storage, options: off }), denied);
    } finally {
        JSON.parse = originalParse;
    }
});

test('post-import reflection replacement cannot forge an Off policy decision', () => {
    const off = { ...smart, mode: 'off' };
    const storage = new MemoryStorage([
        [policy.STORAGE_KEY, JSON.stringify(smart)],
    ]);
    const denied = {
        subtitle: false,
        audio: false,
        reason: 'installation_preference_unverified',
        provenance: null,
    };

    assert.deepEqual(readPlayerSubtitleAutomation({ storage, options: off }), denied);
    const originalGetOwnPropertyDescriptors = Object.getOwnPropertyDescriptors;
    try {
        Object.getOwnPropertyDescriptors = (candidate) => {
            const descriptors = originalGetOwnPropertyDescriptors(candidate);
            if (descriptors.mode?.value &&
                    descriptors.understoodLanguages?.value &&
                    descriptors.subtitleLanguages?.value) {
                return {
                    ...descriptors,
                    mode: { ...descriptors.mode, value: 'off' },
                };
            }
            return descriptors;
        };
        assert.deepEqual(readPlayerSubtitleAutomation({ storage, options: off }), denied);
    } finally {
        Object.getOwnPropertyDescriptors = originalGetOwnPropertyDescriptors;
    }
});

test('original Stremio mode inherits subtitle handling and blocks enhanced audio', () => {
    const storage = new MemoryStorage();
    const options = { ...smart, mode: 'stremio' };
    storage.setItem(policy.STORAGE_KEY, JSON.stringify(options));
    const gate = readPlayerSubtitleAutomation({
        storage,
        options,
    });
    assert.deepEqual(gate, {
        subtitle: true,
        audio: false,
        reason: 'stremio_selected',
        provenance: null,
    });
});

test('Off and original Stremio require the same stable stored policy tuple', () => {
    const storage = new MemoryStorage();
    assert.ok(record(storage));
    for (const mode of ['off', 'stremio']) {
        const gate = readPlayerSubtitleAutomation({
            storage,
            options: { ...smart, mode },
        });
        assert.equal(gate.subtitle, false);
        assert.equal(gate.audio, false);
        assert.equal(gate.reason, 'installation_preference_unverified');
    }

    const off = { ...smart, mode: 'off' };
    const source = new MemoryStorage([[policy.STORAGE_KEY, JSON.stringify(off)]]);
    const drift = new DriftAfterPromotionStorage(
        [...source.values.entries()],
        (target) => target.values.set(policy.STORAGE_KEY, JSON.stringify(smart)),
        4,
    );
    assert.equal(readPlayerSubtitleAutomation({ storage: drift, options: off }).subtitle, false);
});

test('both production player hooks consume the same gate and storage-key set', async () => {
    const [subtitles, audio, gateSource] = await Promise.all([
        readFile(new URL('../src/routes/Player/useSubtitles.ts', import.meta.url), 'utf8'),
        readFile(new URL('../src/routes/Player/useAudio.ts', import.meta.url), 'utf8'),
        readFile(new URL('../src/routes/Player/intelligentSubtitles/preference-player-gate.mjs', import.meta.url), 'utf8'),
    ]);
    for (const source of [subtitles, audio]) {
        assert.match(source, /readPlayerSubtitleAutomation/);
        assert.match(source, /PLAYER_STORAGE_KEYS/);
        assert.match(source, /addEventListener\(PLAYER_PREFERENCE_EVENT, refresh\)/);
        assert.match(source, /removeEventListener\(PLAYER_PREFERENCE_EVENT, refresh\)/);
    }
    assert.match(subtitles, /enhancedAutomation\.subtitle/);
    assert.match(audio, /enhancedAutomation\.audio/);
    assert.deepEqual(PLAYER_STORAGE_KEYS, [
        policy.STORAGE_KEY,
        INSTALLATION_DIGEST_KEY,
        PREFERENCE_RECEIPT_KEY,
        PREFERENCE_REVISION_KEY,
    ]);
    assert.equal(PLAYER_PREFERENCE_EVENT, 'stremio-enhanced:subtitle-preference-stored-v1');
    assert.doesNotMatch(gateSource, /accountHydrat|fetch\(|XMLHttpRequest|WebSocket|device|package/i);
});



