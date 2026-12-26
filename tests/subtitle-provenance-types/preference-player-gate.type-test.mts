import {
    PLAYER_PREFERENCE_EVENT,
    PLAYER_STORAGE_KEYS,
    readPlayerSubtitleAutomation,
    type PlayerSubtitleAutomationGate,
} from '../../src/routes/Player/intelligentSubtitles/preference-player-gate.mjs';
import type { InstallationLocalStorage } from '../../src/routes/Player/intelligentSubtitles/preference-store.mjs';

const storage: InstallationLocalStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
};
const eventName: 'stremio-enhanced:subtitle-preference-stored-v1' = PLAYER_PREFERENCE_EVENT;
const storageKeys: readonly string[] = PLAYER_STORAGE_KEYS;
const gate: PlayerSubtitleAutomationGate = readPlayerSubtitleAutomation({ storage, options: null });

// @ts-expect-error the local notification name cannot be widened to an account-hydration event.
const accountEvent: 'account-hydration' = PLAYER_PREFERENCE_EVENT;
// @ts-expect-error account hydration is not part of the closed player-gate request.
readPlayerSubtitleAutomation({ storage, options: null, accountHydration: true });

void [eventName, storageKeys, gate, accountEvent];
