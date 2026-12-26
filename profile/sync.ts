import type { LevelRecord } from "./level-records";
import type { GameBest } from "./game-best";
import type { GameProgress } from "./game-progress";
import { acceptSyncResponse } from "ziran/mesh/sync";
import { profileEvents } from "./live";
import type { ProfileEvents } from "./live";
import { deletedAccount } from "../account/deleted";
import {
  connectLevelRecords,
  levelRecordEntries,
  readLevelRecord,
  mergeLevelRecord,
  validLevelRecord,
  levelRecordId,
  levelRecordKind,
  levelRecordSchema
} from "./level-records";
import { connectLevelPublications } from "./level-publications";
import { connectGameServices } from "./game-services";
import { connectReferrals } from "./referrals";
import { parseJson, randomId, signal } from "ziran";
import { decodeHex } from "ziran/bytes/hex";
import { isObject } from "ziran/json/json";
import type { DocumentStorage, DocumentWrite } from "ziran/storage/documents";
import type { AccountKeys, KeyProvider } from "ziran/mesh/keys";
import type { BoundSession, LoginResult } from "ziran/mesh/login";
import type { LoginOptions } from "ziran/mesh/login";
import type { ClientId } from "ziran/mesh/client-id";
import type { RegistrationHint } from "ziran/mesh/records";
import type { SyncOptions, SyncResult } from "ziran/mesh/sync";
import { sessionValid } from "ziran/mesh/session";
import { createDevice, readDevicePrivateKey } from "ziran/mesh/device";
import type { DeviceIdentity, DeviceProvider } from "ziran/mesh/device";
import {
  entityRecordCollection,
  entityRecordEnvelope,
  entityRecordKind,
  entityRecordNonceText,
  openEntityRecord,
  sealEntityRecord
} from "../account/encrypted/entity";
import { decodeUtf8, encodeUtf8 } from "ziran/text/utf8";
import { parseRfc3339 } from "ziran/time/rfc3339";
import { formatUtc } from "ziran/time/utc";
import { appearanceId, appearanceSchema } from "../appearance";
import type { Profile } from "./model";
import type { ProfileStore, ProfileWrite } from "./store";
import { rememberAccount } from "../account/known";
import {
  mergeAppearanceRecord,
  mergeProfileRecord,
  profileKind,
  profileRecordClock,
  profileRecordId,
  previousProfileRecordId,
  profileSchema,
  writeAppearanceRecord,
  writeProfileRecord
} from "./records";
import { pictureSets } from "../pictures/sets";
import {
  pictureUnlockDocument,
  pictureUnlockMask,
  pictureUnlockSchema,
  pictureUnlockSet,
  readPictureUnlock
} from "../pictures/unlocks";

import {
  connectGameProgress,
  gameDocument,
  gameProgressId,
  gameProgressKind,
  gameProgressNames,
  gameProgressSchema,
  mergeGameProgress,
  readGameDocument,
  readGameProgress
} from "./game-progress";
import {
  bestDocument,
  bestRecordId,
  connectGameBest,
  gameBestNames,
  gameBestSchema,
  mergeGameBest,
  readBestDocument,
  readGameBest
} from "./game-best";

export interface ProfileSyncDeps {
  events?: ProfileEvents;
  storage: DocumentStorage;
  client: () => ClientId;
  session: { value?: BoundSession };
  login: (options: LoginOptions) => {
    poll: () => LoginResult;
    cancel: () => LoginResult;
  };
  sync: (options: SyncOptions) => { poll: () => SyncResult; cancel: () => SyncResult };
  keys: KeyProvider;
  device: DeviceProvider;
  now: () => number;
}

export interface ProfileSyncScope {
  owner: string;
  origin: string;
  keys: AccountKeys;
  store: ProfileStore;
  value: () => Profile;
  current: () => boolean;
}

interface SyncState {
  origin: string;
  since: number;
  cursor: string;
  pulled: boolean;
  appearance: number;
  profile: number;
  unlocks: number;
  games: { [id: string]: string };
  best: { [id: string]: number };
  levels: { [id: string]: number };
  /** Set by versions that read the server's level times; earlier ones skipped every level. */
  levelsRead: true;
  previouslyPulled?: true;
  registered?: RegistrationHint;
}

const interval = 60000;
const delay = 120;
const retryDelay = 30000;
const plainLimit = 146432;

let deps: ProfileSyncDeps | undefined;
let scopeKey = "";
let state: SyncState | undefined;
let device: DeviceIdentity | undefined;
let login: { poll: () => LoginResult; cancel: () => LoginResult } | undefined;
let request: { poll: () => SyncResult; cancel: () => SyncResult } | undefined;
let requestBody = "";
let checkpoint: DocumentWrite | undefined;
let uploads = { appearance: -1, profile: -1, unlocks: 0 };
let received = { appearance: -1, profile: "", unlocks: 0, legacyChanged: false };
let merging: { write: DocumentWrite; response: Record<string, unknown> } | undefined;
let uploadedLevels: { [id: string]: number } = {};
let receivedLevels: { [id: string]: number } = {};
let uploadedGames: { [id: string]: string } = {};
let receivedGames: { [game: string]: string } = {};
let uploadedBest: { [id: string]: number } = {};
let receivedBest: { [game: string]: number } = {};
let gameMerges: DocumentWrite[] = [];
let nextRound = 0;
let inspectChanges = 0;
let inspected: number | undefined;
let live: ReturnType<typeof profileEvents> | undefined;
let rounds = 0;

export const profileSynced = signal(""),
  profileSyncStatus = signal("idle");

export function profileSyncConnection(): ProfileSyncDeps | undefined {
  return deps;
}

export function connectProfileSync(value: ProfileSyncDeps) {
  connectLevelRecords(value.storage);
  connectLevelPublications(value);
  connectGameProgress(value.storage);
  connectGameBest(value.storage);
  connectGameServices(
    value,
    undefined,
    () => deviceIdentity(value.storage, value.device)?.device
  );
  connectReferrals(value);
  live?.reset();
  live = value.events === undefined ? undefined : profileEvents(value.events);
  deps = value;
}

function stateName(owner: string): string {
  return "profile-sync." + owner + ".json";
}

function freshState(origin: string): SyncState {
  return {
    origin,
    since: 0,
    cursor: "",
    pulled: false,
    appearance: 0,
    profile: 0,
    unlocks: 0,
    games: {},
    best: {},
    levels: {},
    levelsRead: true
  };
}

function number(value: unknown): number {
  return typeof value === "number" && Math.floor(value) === value && value >= 0
    ? value
    : -1;
}

function readState(storage: DocumentStorage, owner: string, origin: string): SyncState {
  const document = storage.read(stateName(owner));
  if (!document.ok || document.missing) {
    return freshState(origin);
  }
  const parsed = parseJson(document.text);
  if (!parsed.ok || !isObject(parsed.value) || parsed.value.origin !== origin) {
    return freshState(origin);
  }
  const v = parsed.value;
  const since = number(v.since),
    appearance = number(v.appearance),
    profile = number(v.profile);
  if (since < 0 || appearance < 0 || profile < 0 || typeof v.cursor !== "string") {
    return freshState(origin);
  }
  const unlocks = number(v.unlocks);
  if (unlocks < 0 || unlocks > pictureUnlockMask) {
    // Older cursors skipped unlock records and acknowledged the old details ID.
    // Pull all records once without hiding an already available profile locale.
    const migrated = freshState(origin);
    migrated.appearance = appearance;
    if (v.pulled === true) {
      migrated.previouslyPulled = true;
    }
    if (isObject(v.registered)) {
      migrated.registered = v.registered as unknown as RegistrationHint;
    }
    return migrated;
  }
  const result: SyncState = {
    origin,
    since,
    cursor: v.cursor,
    pulled: v.pulled === true,
    appearance,
    profile,
    unlocks,
    games: {},
    best: {},
    levels: {},
    levelsRead: true
  };
  if (isObject(v.games)) {
    const ids = Object.keys(v.games);
    for (let index = 0; index < ids.length; index++) {
      const id = ids[index],
        text = v.games[id];
      if (typeof text === "string") {
        const game = readGameDocument(text);
        if (game !== undefined && gameProgressId(game.game) === id) {
          result.games[id] = gameDocument(game);
        }
      }
    }
  }
  if (isObject(v.best)) {
    const ids = Object.keys(v.best);
    for (let i = 0; i < ids.length; i++) {
      const clock = number(v.best[ids[i]]);
      if (clock > 0) {
        result.best[ids[i]] = clock;
      }
    }
  }
  if (isObject(v.levels)) {
    const ids = Object.keys(v.levels);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i],
        clock = number(v.levels[id]);
      if (levelRecordId(id) && clock > 0) {
        result.levels[id] = clock;
      }
    }
  }
  if (
    !isObject(v.games) ||
    !isObject(v.best) ||
    !isObject(v.levels) ||
    v.levelsRead !== true
  ) {
    // An older version skipped these records. Pull them once from the beginning
    // before acknowledging this device's own on the shared account.
    result.since = 0;
    result.cursor = "";
    result.previouslyPulled = result.pulled ? true : undefined;
    result.pulled = false;
  }
  if (v.previouslyPulled === true) {
    result.previouslyPulled = true;
  }
  if (isObject(v.registered)) {
    result.registered = v.registered as unknown as RegistrationHint;
  }
  return result;
}

function saveState(storage: DocumentStorage, owner: string, value: SyncState) {
  const name = stateName(owner);
  const current = storage.read(name);
  if (!current.ok) {
    return undefined;
  }
  const version = current.missing ? { missing: true } : { text: current.text };
  return storage.writeIf(name, JSON.stringify(value), version);
}

function deviceIdentity(storage: DocumentStorage, provider: DeviceProvider) {
  if (device !== undefined) {
    return device;
  }
  const saved = storage.read("device.mldsa44.key");
  if (!saved.ok) {
    return undefined;
  }
  if (!saved.missing) {
    const read = readDevicePrivateKey(saved.text, provider);
    if (read.ok) {
      device = read.identity;
      return device;
    }
    return undefined;
  }
  const created = createDevice(provider);
  if (!created.ok) {
    return undefined;
  }
  const privateKey = created.identity.exportPrivateKey();
  if (
    privateKey === undefined ||
    storage.writeIf("device.mldsa44.key", privateKey, { missing: true }) === undefined
  ) {
    created.identity.release();
    return undefined;
  }
  device = created.identity;
  return device;
}

function random64(): string | undefined {
  return randomId() + randomId();
}

function nonce(): number[] | undefined {
  const bytes = decodeHex(randomId() + randomId());
  if (bytes === undefined) {
    return undefined;
  }
  const result: number[] = [];
  for (let i = 0; i < 24; i++) {
    result.push(bytes[i]);
  }
  return result;
}

function sealed(
  privateKey: number[],
  owner: string,
  id: string,
  schema: string,
  document: string,
  changed: number,
  kind = profileKind
): string | undefined {
  const collection = entityRecordCollection(kind);
  const bytes = nonce();
  if (collection === undefined || bytes === undefined) {
    return undefined;
  }
  const text = sealEntityRecord(
    privateKey,
    { account_id: owner, kind, id, schema },
    encodeUtf8(document),
    bytes
  );
  const nonceText = entityRecordNonceText(bytes);
  if (text === undefined || nonceText === undefined) {
    return undefined;
  }
  return JSON.stringify({
    collection,
    id,
    key_id: "entity-v1",
    nonce: nonceText,
    ciphertext: text,
    updated_at: formatUtc(changed),
    schema_version: 1
  });
}

function body(
  scope: ProfileSyncScope,
  client: string,
  value: Profile
): string | undefined {
  const current = state as SyncState;
  const privateKey = decodeHex(scope.keys.privateKey);
  if (privateKey === undefined) {
    return undefined;
  }
  uploads = { appearance: -1, profile: -1, unlocks: 0 };
  uploadedGames = {};
  uploadedBest = {};
  uploadedLevels = {};
  let records = "";
  let recordCount = 0;
  if (current.pulled && current.cursor === "") {
    if (value.appearance_changed > current.appearance) {
      const document = writeAppearanceRecord(value);
      const record =
        document === undefined
          ? undefined
          : sealed(
              privateKey,
              scope.owner,
              appearanceId,
              appearanceSchema,
              document,
              value.appearance_changed
            );
      if (record !== undefined) {
        records += (records === "" ? "" : ",") + record;
        recordCount++;
        uploads.appearance = value.appearance_changed;
      }
    }
    const clock = profileRecordClock(value);
    if (clock > current.profile) {
      const record = sealed(
        privateKey,
        scope.owner,
        profileRecordId,
        profileSchema,
        writeProfileRecord(value),
        clock
      );
      if (record !== undefined) {
        records += (records === "" ? "" : ",") + record;
        recordCount++;
        uploads.profile = clock;
      }
    }
    const pendingUnlocks = value.picture_unlocks & ~current.unlocks;
    for (let index = 0; index < pictureSets.length; index++) {
      const set = pictureSets[index];
      const bit = 1 << index;
      // Preserve the old details record until those details have been copied.
      if (
        (pendingUnlocks & bit) === 0 ||
        (set.unlockId === previousProfileRecordId && clock > current.profile)
      ) {
        continue;
      }
      const record = sealed(
        privateKey,
        scope.owner,
        set.unlockId,
        pictureUnlockSchema,
        pictureUnlockDocument(set.app),
        Date.now()
      );
      if (record !== undefined) {
        records += (records === "" ? "" : ",") + record;
        recordCount++;
        uploads.unlocks |= bit;
      }
    }
  }
  if (current.pulled && current.cursor === "") {
    const names = gameProgressNames();

    for (let index = 0; index < names.length && recordCount < 16; index++) {
      const game = readGameProgress(scope.owner, names[index]);
      if (game === undefined || (game.unlocked === 1 && game.completed === "")) {
        continue;
      }
      const id = gameProgressId(game.game),
        text = gameDocument(game);
      if (current.games[id] === text) {
        continue;
      }
      const record = sealed(
        privateKey,
        scope.owner,
        id,
        gameProgressSchema,
        text,
        game.updated_at,
        gameProgressKind
      );
      if (record !== undefined) {
        records += (records === "" ? "" : ",") + record;
        recordCount++;
        uploadedGames[id] = text;
      }
    }
    for (const name of gameBestNames()) {
      const best = readGameBest(scope.owner, name);
      const id = bestRecordId(name);
      if (
        recordCount >= 16 ||
        best === undefined ||
        best.updated_at === 0 ||
        current.best[id] === best.updated_at
      ) {
        continue;
      }
      const record = sealed(
        privateKey,
        scope.owner,
        id,
        gameBestSchema,
        bestDocument(best),
        best.updated_at,
        gameProgressKind
      );
      if (record !== undefined) {
        records += (records === "" ? "" : ",") + record;
        recordCount++;
        uploadedBest[id] = best.updated_at;
      }
    }
  }
  if (current.pulled && current.cursor === "") {
    const entries = levelRecordEntries(scope.owner);
    for (let i = 0; i < entries.length && recordCount < 16; i++) {
      const entry = entries[i];
      if (current.levels[entry.id] === entry.changed) {
        continue;
      }
      const value = readLevelRecord(scope.owner, entry.id);
      if (value === undefined) {
        continue;
      }
      const record = entry.deleted
        ? JSON.stringify({
            collection: entityRecordCollection(levelRecordKind),
            id: entry.id,
            key_id: "entity-v1",
            updated_at: formatUtc(entry.changed),
            deleted_at: entry.changed
          })
        : sealed(
            privateKey,
            scope.owner,
            entry.id,
            levelRecordSchema,
            value.document,
            entry.changed,
            levelRecordKind
          );
      if (record !== undefined) {
        records += (records === "" ? "" : ",") + record;
        recordCount++;
        uploadedLevels[entry.id] = entry.changed;
      }
    }
  }
  privateKey.fill(0);
  return (
    '{"protocol_version":6,"app_id":"entity","user_id_hash":"' +
    scope.owner +
    '","client_id":"' +
    client +
    '","since_server_version":' +
    current.since +
    ',"encrypted_records_only":true,"record_limit":16' +
    (current.cursor !== "" ? ',"record_cursor":' + current.cursor : "") +
    ',"encrypted_records":[' +
    records +
    "]}"
  );
}

interface ProfileRecord {
  id: string;
  schema: string;
  document: string;
}

function openRecord(
  scope: ProfileSyncScope,
  privateKey: number[],
  record: Record<string, unknown>
): ProfileRecord | undefined {
  const collection = record.collection,
    id = record.id,
    cipher = record.ciphertext;
  if (
    typeof collection !== "string" ||
    (entityRecordKind(collection) !== profileKind &&
      entityRecordKind(collection) !== gameProgressKind &&
      entityRecordKind(collection) !== levelRecordKind) ||
    typeof id !== "string" ||
    (entityRecordKind(collection) === profileKind &&
      id !== appearanceId &&
      id !== profileRecordId &&
      pictureUnlockSet(id) < 0) ||
    record.key_id !== "entity-v1" ||
    typeof cipher !== "string" ||
    (record.deleted_at !== undefined && record.deleted_at !== 0)
  ) {
    return undefined;
  }
  const envelope = entityRecordEnvelope(cipher);
  const envelopeText = envelope === undefined ? undefined : decodeUtf8(envelope);
  if (envelopeText === undefined) {
    return undefined;
  }
  const opened = openEntityRecord(
    privateKey,
    {
      account_id: scope.owner,
      kind: entityRecordKind(collection) as string,
      id,
      schema: ""
    },
    envelopeText,
    plainLimit
  );
  if (opened === undefined) {
    return undefined;
  }
  const schema = opened.schema;
  const matches =
    (entityRecordKind(collection) === levelRecordKind &&
      levelRecordId(id) &&
      schema === levelRecordSchema) ||
    (entityRecordKind(collection) === gameProgressKind &&
      (schema === gameProgressSchema || schema === gameBestSchema)) ||
    (entityRecordKind(collection) === profileKind &&
      ((id === appearanceId && schema === appearanceSchema) ||
        ((id === profileRecordId || id === previousProfileRecordId) &&
          schema === profileSchema) ||
        (pictureUnlockSet(id) >= 0 && schema === pictureUnlockSchema)));
  const document = matches ? decodeUtf8(opened.plaintext) : undefined;
  return document === undefined ? undefined : { id, schema, document };
}

function receivedAppearanceClock(document: string): number {
  const parsed = parseJson(document);
  return parsed.ok && isObject(parsed.value)
    ? number(parsed.value.appearance_changed)
    : -1;
}

function incoming(scope: ProfileSyncScope, response: Record<string, unknown>) {
  const found: ProfileRecord[] = [];
  received = { appearance: -1, profile: "", unlocks: 0, legacyChanged: false };
  receivedGames = {};
  receivedBest = {};
  receivedLevels = {};
  gameMerges = [];
  const changes = response.changes;
  const list = isObject(changes) ? changes.encrypted_records : undefined;
  if (list === undefined) return found;
  if (!Array.isArray(list)) return undefined;
  if (list.length === 0) return found;
  const privateKey = decodeHex(scope.keys.privateKey);
  if (privateKey === undefined) return undefined;
  // Validate the whole page before scheduling any game or catalog writes.
  const levels: LevelRecord[] = [];
  const games: GameProgress[] = [];
  const scores: GameBest[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!isObject(item) || typeof item.collection !== "string") {
      privateKey.fill(0);
      return undefined;
    }
    const kind = entityRecordKind(item.collection);
    if (kind === levelRecordKind) {
      const changed =
        typeof item.updated_at === "string" ? parseRfc3339(item.updated_at) : 0;
      const deleted = typeof item.deleted_at === "number" && item.deleted_at > 0;
      const opened = deleted ? undefined : openRecord(scope, privateKey, item);
      const level = {
        id: item.id,
        schema: levelRecordSchema,
        changed,
        deleted,
        document: deleted ? "{}" : opened?.document
      };
      if (item.key_id !== "entity-v1" || !validLevelRecord(level)) {
        privateKey.fill(0);
        return undefined;
      }
      levels.push(level);
      continue;
    }
    const opened = openRecord(scope, privateKey, item);
    if (opened === undefined) {
      const knownProfile =
        kind === profileKind &&
        typeof item.id === "string" &&
        (item.id === appearanceId ||
          item.id === profileRecordId ||
          pictureUnlockSet(item.id) >= 0);
      if (kind === gameProgressKind || knownProfile) {
        privateKey.fill(0);
        return undefined;
      }
      continue;
    }
    if (opened.schema === gameProgressSchema) {
      const game = readGameDocument(opened.document);
      if (game === undefined || gameProgressId(game.game) !== opened.id) {
        privateKey.fill(0);
        return undefined;
      }
      games.push(game);
      continue;
    }
    if (opened.schema === gameBestSchema) {
      const best = readBestDocument(opened.document);
      if (best === undefined || bestRecordId(best.game) !== opened.id) {
        privateKey.fill(0);
        return undefined;
      }
      scores.push(best);
      continue;
    }
    if (opened.schema === pictureUnlockSchema) {
      received.unlocks |= readPictureUnlock(opened.id, opened.document);
      continue;
    }
    found.push(opened);
    if (opened.id === appearanceId) {
      received.appearance = Math.max(
        received.appearance,
        receivedAppearanceClock(opened.document)
      );
    } else if (opened.id === profileRecordId) {
      received.profile = opened.document;
    }
  }
  privateKey.fill(0);
  for (const level of levels) {
    const write = mergeLevelRecord(scope.owner, level);
    if (write === undefined) return undefined;
    gameMerges.push(write);
    receivedLevels[level.id] = level.changed;
  }
  for (const game of games) {
    const write = mergeGameProgress(scope.owner, game);
    if (write === undefined) return undefined;
    gameMerges.push(write);
    receivedGames[game.game] = gameDocument(game);
  }
  for (const best of scores) {
    const write = mergeGameBest(scope.owner, best);
    if (write === undefined) return undefined;
    gameMerges.push(write);
    receivedBest[best.game] = best.updated_at;
  }
  return found;
}

function merge(
  scope: ProfileSyncScope,
  response: Record<string, unknown>
): ProfileWrite | undefined {
  const records = incoming(scope, response);
  if (records === undefined) return { ok: false, error: "unreadable-record" };
  if (records.length === 0 && received.unlocks === 0 && gameMerges.length === 0) {
    return undefined;
  }
  let changed = false;
  const write = scope.store.update((value) => {
    const unlocks = value.picture_unlocks | received.unlocks;
    changed = value.picture_unlocks !== unlocks;
    value.picture_unlocks = unlocks;
    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      const merged =
        record.id === appearanceId
          ? mergeAppearanceRecord(value, record.document)
          : mergeProfileRecord(value, record.document);
      if (merged && record.id === previousProfileRecordId) {
        received.legacyChanged = true;
      }
      changed = merged || changed;
    }
    return changed;
  }, true); // Remote fields already carry the times of their original edits.
  const pending = gameMerges;
  if (changed) {
    if (!write.ok) {
      return write;
    }
    pending.push(write.write);
  }
  if (pending.length === 0) {
    return undefined;
  }
  return {
    ok: true,
    write: {
      done: () => {
        let done = true;
        for (let index = 0; index < pending.length; index++) {
          done = pending[index].done() && done;
        }
        return done;
      },
      failed: () => {
        for (let index = 0; index < pending.length; index++) {
          if (pending[index].failed()) {
            return true;
          }
        }
        return false;
      },
      conflict: () => {
        for (let index = 0; index < pending.length; index++) {
          if (pending[index].conflict()) {
            return true;
          }
        }
        return false;
      }
    }
  };
}

function finish(scope: ProfileSyncScope, response: Record<string, unknown>): boolean {
  const current = state as SyncState;
  const storage = (deps as ProfileSyncDeps).storage;
  const version = number(response.server_version);
  if (version < 0) {
    return false;
  }
  if (uploads.appearance > current.appearance) {
    current.appearance = uploads.appearance;
  }
  if (uploads.profile > current.profile) {
    current.profile = uploads.profile;
  }
  const read = scope.store.read();
  if (read.ok) {
    if (
      received.appearance >= 0 &&
      read.value.appearance_changed <= received.appearance
    ) {
      current.appearance = Math.max(current.appearance, read.value.appearance_changed);
    }
    if (received.profile === writeProfileRecord(read.value)) {
      current.profile = Math.max(current.profile, profileRecordClock(read.value));
    } else if (received.legacyChanged) {
      current.profile = 0;
    }
  }
  const uploadedIds = Object.keys(uploadedGames);
  for (let index = 0; index < uploadedIds.length; index++) {
    const id = uploadedIds[index];
    current.games[id] = uploadedGames[id];
  }
  const receivedNames = Object.keys(receivedGames);
  for (let index = 0; index < receivedNames.length; index++) {
    const name = receivedNames[index];
    const game = readGameProgress(scope.owner, name);
    if (game !== undefined && gameDocument(game) === receivedGames[name]) {
      current.games[gameProgressId(name)] = receivedGames[name];
    }
  }
  for (const id of Object.keys(uploadedBest)) {
    current.best[id] = uploadedBest[id];
  }
  for (const name of Object.keys(receivedBest)) {
    const best = readGameBest(scope.owner, name);
    // A merge that added something has a newer time and is sent next.
    if (best !== undefined && best.updated_at === receivedBest[name]) {
      current.best[bestRecordId(name)] = best.updated_at;
    }
  }
  const levelIds = Object.keys(uploadedLevels);
  for (let i = 0; i < levelIds.length; i++) {
    current.levels[levelIds[i]] = uploadedLevels[levelIds[i]];
  }
  const pulledLevels = Object.keys(receivedLevels);
  for (let i = 0; i < pulledLevels.length; i++) {
    const id = pulledLevels[i],
      value = readLevelRecord(scope.owner, id);
    if (value !== undefined && value.changed === receivedLevels[id]) {
      current.levels[id] = receivedLevels[id];
    }
  }
  uploadedLevels = {};
  receivedLevels = {};
  uploadedGames = {};
  receivedGames = {};
  uploadedBest = {};
  receivedBest = {};
  current.unlocks |= uploads.unlocks | received.unlocks;
  received = { appearance: -1, profile: "", unlocks: 0, legacyChanged: false };
  const cursor = response.record_cursor;
  current.cursor = isObject(cursor) ? JSON.stringify(cursor) : "";
  const more = current.cursor !== "";
  if (!more && response.changes_complete !== false) {
    current.since = version;
    current.pulled = true;
    current.previouslyPulled = undefined;
  }
  checkpoint = saveState(storage, scope.owner, current);
  if (checkpoint === undefined) {
    state = readState(storage, scope.owner, scope.origin);
    return false;
  }
  return true;
}

function acknowledge(scope: ProfileSyncScope, time: number) {
  const current = state as SyncState;
  if (current.pulled) {
    profileSynced.value = scope.owner + "\n" + scope.origin;
  }
  // Schedule both read-only responses and completed local merges here. The
  // stored profile already includes the merge, even before the UI refreshes.
  const read = scope.store.read();
  const pending = current.cursor !== "" || dirty(read.ok ? read.value : scope.value());
  profileSyncStatus.value = pending ? "syncing" : "synced";
  nextRound = pending && rounds < 32 ? 0 : time + interval;
  if (!pending) {
    rounds = 0;
  }
  return true;
}

function profileDirty(value: Profile, current: SyncState): boolean {
  return (
    value.appearance_changed > current.appearance ||
    profileRecordClock(value) > current.profile ||
    (value.picture_unlocks & ~current.unlocks) !== 0
  );
}

function dirty(value: Profile): boolean {
  const current = state as SyncState;
  return profileDirty(value, current) || progressDirty(value, current);
}

function progressDirty(value: Profile, current: SyncState): boolean {
  const entries = levelRecordEntries(value.owner_id);
  for (let i = 0; i < entries.length; i++) {
    if (current.levels[entries[i].id] !== entries[i].changed) {
      return true;
    }
  }
  const names = gameProgressNames();
  for (let index = 0; index < names.length; index++) {
    const game = readGameProgress(value.owner_id, names[index]);
    if (
      game !== undefined &&
      (game.unlocked > 1 || game.completed !== "") &&
      current.games[gameProgressId(game.game)] !== gameDocument(game)
    ) {
      return true;
    }
  }
  return gameBestNames().some((name) => {
    const best = readGameBest(value.owner_id, name);
    return (
      best !== undefined &&
      best.updated_at > 0 &&
      current.best[bestRecordId(name)] !== best.updated_at
    );
  });
}

function stop() {
  live?.reset();
  inspectChanges = 0;
  inspected = undefined;
  if (login !== undefined) {
    login.cancel();
  }
  if (request !== undefined) {
    request.cancel();
  }
  login = undefined;
  request = undefined;
  merging = undefined;
  checkpoint = undefined;
  requestBody = "";
}

// The game and level documents can only differ after a document changed.
function documentsChanged(storage: DocumentStorage): boolean {
  const changes = storage.changes?.();
  return changes === undefined || changes !== inspected;
}

/** When pumpProfileSync() has work again, like accountsDue(). */
export function profileSyncDue(): number {
  const d = deps;
  if (d === undefined || state === undefined) {
    return Infinity;
  }
  if (
    live !== undefined ||
    login !== undefined ||
    request !== undefined ||
    merging ||
    checkpoint
  ) {
    return 0;
  }
  const inspects = state.pulled && profileSyncStatus.value !== "failed";
  return inspects && documentsChanged(d.storage)
    ? Math.min(nextRound, inspectChanges)
    : nextRound;
}

export function profileSyncReady(owner: string, origin: string): boolean {
  if (owner === "" || profileSynced.value === owner + "\n" + origin) {
    return true;
  }
  const d = deps;
  if (d === undefined) {
    return false;
  }
  const saved = readState(d.storage, owner, origin);
  if (!saved.pulled && !saved.previouslyPulled) {
    return false;
  }
  profileSynced.value = owner + "\n" + origin;
  return true;
}

function begin(scope: ProfileSyncScope, time: number): void {
  const d = deps as ProfileSyncDeps;
  const client = d.client();
  if (client.state !== "ready") {
    if (client.state === "error") {
      nextRound = time + retryDelay;
    }
    return;
  }
  const identity = deviceIdentity(d.storage, d.device);
  if (identity === undefined) {
    profileSyncStatus.value = "failed";
    nextRound = time + retryDelay;
    return;
  }
  const session = d.session.value;
  if (
    session === undefined ||
    session.origin !== scope.origin ||
    session.accountId !== scope.owner ||
    session.clientId !== client.id ||
    !sessionValid(session.value, d.now())
  ) {
    d.session.value = undefined;
    login = d.login({
      origin: scope.origin,
      identity: {
        accountId: scope.owner,
        publicKey: scope.keys.publicKey,
        clientId: client.id,
        restore: false
      },
      sign: (message) => {
        const signed = d.keys.sign(scope.keys.privateKey, message);
        return signed.ok ? signed.signature : undefined;
      },
      now: d.now
    });
    profileSyncStatus.value = "syncing";
    return;
  }
  const read = scope.store.read();
  if (!read.ok) {
    nextRound = time + retryDelay;
    return;
  }
  const text = body(scope, client.id, read.value);
  if (text === undefined) {
    profileSyncStatus.value = "failed";
    nextRound = time + retryDelay;
    return;
  }
  const current = state as SyncState;
  const options: SyncOptions = {
    origin: scope.origin,
    account: { accountId: scope.owner, clientId: client.id },
    appId: "entity",
    session,
    device: identity.device,
    sign: (message) => {
      const signed = d.keys.sign(scope.keys.privateKey, message);
      return signed.ok ? signed.signature : undefined;
    },
    now: d.now,
    random: random64,
    body: text
  };
  if (current.registered !== undefined) {
    options.registered = current.registered;
  }
  requestBody = text;
  request = d.sync(options);
  rounds++;
  profileSyncStatus.value = "syncing";
}

export function pumpProfileSync(scope: ProfileSyncScope | undefined): boolean {
  const d = deps;
  if (d === undefined) {
    return false;
  }
  const key = scope === undefined ? "" : scope.owner + "\n" + scope.origin;
  if (key !== scopeKey) {
    stop();
    scopeKey = key;
    state =
      scope === undefined ? undefined : readState(d.storage, scope.owner, scope.origin);
    nextRound = 0;
    rounds = 0;
    profileSyncStatus.value = scope === undefined ? "idle" : "pending";
    if (
      state !== undefined &&
      (state.pulled || state.previouslyPulled) &&
      scope !== undefined
    ) {
      profileSynced.value = key;
    }
  }
  const time = Date.now();
  if (
    scope === undefined ||
    state === undefined ||
    !scope.current() ||
    // A deleted account waits for the person's answer.
    deletedAccount.value === scope.owner
  ) {
    live?.poll(undefined, time, d.now, false);
    return false;
  }
  const session = d.session.value;
  const connected = live?.poll(
    session !== undefined &&
      session.accountId === scope.owner &&
      session.origin === scope.origin
      ? session
      : undefined,
    time,
    d.now,
    profileSyncStatus.value === "failed"
  );
  if (connected) {
    nextRound = 0;
  }
  if (checkpoint !== undefined) {
    if (checkpoint.done()) {
      checkpoint = undefined;
      return acknowledge(scope, time);
    }
    if (checkpoint.failed() || checkpoint.conflict()) {
      checkpoint = undefined;
      state = readState(d.storage, scope.owner, scope.origin);
      profileSyncStatus.value = "failed";
      nextRound = time + retryDelay;
    }
    return false;
  }
  if (merging !== undefined) {
    const write = merging.write;
    if (write.done()) {
      const response = merging.response;
      merging = undefined;
      if (!finish(scope, response)) {
        nextRound = time + retryDelay;
        profileSyncStatus.value = "failed";
      }
      return true;
    }
    if (write.conflict() || write.failed()) {
      merging = undefined;
      profileSyncStatus.value = "failed";
      nextRound = time + delay;
    }
    return false;
  }
  if (login !== undefined) {
    const result = login.poll();
    if (result.state === "pending") {
      return false;
    }
    login = undefined;
    if (result.state === "ready") {
      d.session.value = result.session;
      const value = result.session.value;
      if (value.aliasKnown && value.alias !== "") {
        rememberAccount(scope.owner, value.alias);
      }
      nextRound = 0;
    } else {
      profileSyncStatus.value = "failed";
      nextRound = deletedAccount.value === scope.owner ? 0 : time + retryDelay;
    }
    return false;
  }
  if (request !== undefined) {
    const result = request.poll();
    if (result.state === "pending") {
      return false;
    }
    request = undefined;
    if (result.state !== "ready" || result.status !== 200) {
      if (result.state === "ready" && result.status === 401) {
        d.session.value = undefined;
      }
      if (result.state === "error" && result.code === 7) {
        d.session.value = undefined;
      }
      profileSyncStatus.value = "failed";
      nextRound = time + retryDelay;
      return false;
    }
    if (result.registration !== null) {
      (state as SyncState).registered = result.registration;
    }
    const page = acceptSyncResponse(
      requestBody,
      result.body,
      {
        enabled: true,
        pending: state.cursor !== "",
        cursor: state.cursor
      },
      16
    );
    requestBody = "";
    const parsed = parseJson(result.body);
    if (page === undefined || !parsed.ok || !isObject(parsed.value)) {
      profileSyncStatus.value = "failed";
      nextRound = time + retryDelay;
      return false;
    }
    const response = parsed.value as Record<string, unknown>;
    const write = merge(scope, response);
    if (write !== undefined && write.ok && !write.write.done()) {
      merging = { write: write.write, response };
      return false;
    }
    if (write !== undefined && !write.ok) {
      profileSyncStatus.value = "failed";
      nextRound = time + retryDelay;
      return false;
    }
    if (!finish(scope, response)) {
      profileSyncStatus.value = "failed";
      nextRound = time + retryDelay;
      return false;
    }
    return true;
  }
  // Drain hints only after the last transaction commits. Its own notification
  // then compares equal, while a later edit schedules one additional pull.
  if (live?.changed(state.since)) {
    nextRound = 0;
  }
  if (time < nextRound && nextRound - time <= interval) {
    if (
      state.pulled &&
      nextRound - time > delay &&
      profileSyncStatus.value !== "failed"
    ) {
      // The in-memory clocks change as soon as a profile write commits.
      // Only the separate game and level documents need periodic inspection.
      const value = scope.value();
      if (profileDirty(value, state)) {
        nextRound = time + delay;
      } else if (
        (time >= inspectChanges || inspectChanges - time > 100) &&
        documentsChanged(d.storage)
      ) {
        inspectChanges = time + 100;
        inspected = d.storage.changes?.();
        if (progressDirty(value, state)) {
          nextRound = time + delay;
        }
      }
    }
    return false;
  }
  begin(scope, time);
  return false;
}
