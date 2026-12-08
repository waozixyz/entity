import { parseJson } from "ziran";
import { isObject } from "../../../../modules/json/json";
import { pictureSets } from "./sets";

// Original Entity picture-set unlock persistence and sync, ported from
// src/native_host.zi at revision 11a54acb: EntityHostLocalPictureSet and
// EntityHostPictureSetOwned with the record formats of entity_records. Each
// set's first use on this device is kept in a marker file and the signed-in
// account keeps one monotonic unlock record ("entity.records", kind
// "profile") that other devices read through the account sync. A set is
// unlocked when either says so; bundled art, other apps and this store alone
// never grant an unlock, and records are asked only while the predicate is
// asked. The host supplies every outside dependency, so creating the store
// binds no provider and sends no request.

// Original record identity and reply schema, shared with the records engine.
export const PICTURE_UNLOCK_KIND = "profile";
export const PICTURE_UNLOCK_SCHEMA = "entity.picture-unlock.v1";
// Original retry window for marker probes and record refreshes.
const UNLOCK_RETRY_MS = 2000;
// Original marker folder under the data root, one file per app whose content
// is exactly the app name.
const UNLOCK_MARKERS_FOLDER = "picture-unlocks";

export interface PictureUnlockMarkers {
  // The data root for markers, the original NativeRoot with the account
  // folder as its fallback; "" when no folder is available.
  base: () => string;
  // The original NativeDirectory (Kryon AppPrivateDirectory): the path must
  // exist as this user's private folder, created when the host can; false
  // when it cannot be provided.
  directory: (path: string) => boolean;
  // One marker file's text, or undefined when it is missing, empty or
  // unreadable, like the original NativeRead.
  read: (path: string) => string | undefined;
  // Atomically replaces one marker file, like the original NativeWrite.
  write: (path: string, text: string) => boolean;
}

export interface PictureUnlockHost {
  // Milliseconds clock, the original RecordsNow.
  now: () => number;
  // Version of this device's records copy, bumped whenever a sync changes
  // it, the original records_revision. Cached record answers stay valid
  // until it or the account changes.
  revision: () => number;
  // The signed-in account's public id, or undefined before the account is
  // ready, the original account_standalone_ready and public id.
  account: () => { owner: string } | undefined;
  // The account's records service, the original EntityRecordsAnswer: it
  // takes the original request JSON and answers at once from this device's
  // copy; its sync engine moves dirty records to the node in the background.
  records: (request: string) => string;
  // The game context Entity is showing, the original EntityHostGameContext
  // value, "" outside games.
  game: () => string;
  // The host application id, the original account_application_id.
  applicationId: () => string;
  // Whether a set's owning desktop app is installed, asked with the set's
  // desktop identity, the original EntityHostPictureAppInstalled.
  installed: (desktopId: string) => boolean;
  // The first-use marker storage.
  markers: PictureUnlockMarkers;
  // Called after a marker write like the original AccountStorePersist.
  persist?: () => void;
}

// The set owning an app, or -1 like the original PfpSetForApp.
function setForApp(app: string): number {
  for (let index = 0; index < pictureSets.length; index++) {
    if (pictureSets[index].app === app) {
      return index;
    }
  }
  return -1;
}

// Original EntityHostPictureApp: the game context first, else the mapped
// application id.
function contextApp(host: PictureUnlockHost): string {
  const game = host.game();
  if (game !== "") {
    return game;
  }
  const app = host.applicationId();
  return app === "arcade" ? "shovey" : app === "inbe" ? "breeze" : app;
}

// The original marker path: picture-unlocks under the data root, one file
// per app; "" when the set, the root or the folder is unavailable.
function markerPath(host: PictureUnlockHost, app: string): string {
  if (setForApp(app) < 0) {
    return "";
  }
  const base = host.markers.base();
  if (base === "") {
    return "";
  }
  const folder = base + "/" + UNLOCK_MARKERS_FOLDER;
  if (!host.markers.directory(folder)) {
    return "";
  }
  return folder + "/" + app;
}

// One parsed records reply: the original get and put outcomes.
type UnlockReply =
  { status: "done"; owned: boolean } | { status: "missing" } | { status: "rejected" };

// Original parsing of a get reply: the schema and the document's app decide
// ownership; the document version is not checked.
function parseUnlockGet(reply: string, app: string): UnlockReply {
  const decoded = parseJson(reply);
  if (!decoded.ok || !isObject(decoded.value)) {
    return { status: "rejected" };
  }
  const value = decoded.value;
  if (value.status === "missing") {
    return { status: "missing" };
  }
  if (value.status !== "done") {
    return { status: "rejected" };
  }
  const document = value.document;
  return {
    status: "done",
    owned:
      value.schema === PICTURE_UNLOCK_SCHEMA &&
      isObject(document) &&
      document.app === app
  };
}

// Original parsing of a put reply: only a done answer owns the record.
function parseUnlockPut(reply: string): boolean {
  const decoded = parseJson(reply);
  return decoded.ok && isObject(decoded.value) && decoded.value.status === "done";
}

// The original request JSON, byte for byte.
function unlockGetRequest(id: string): string {
  return JSON.stringify({ operation: "get", kind: PICTURE_UNLOCK_KIND, id });
}

function unlockPutRequest(id: string, app: string): string {
  return JSON.stringify({
    operation: "put",
    kind: PICTURE_UNLOCK_KIND,
    id,
    schema: PICTURE_UNLOCK_SCHEMA,
    document: { version: 1, app }
  });
}

// The per-set account record cache, the original PictureUnlockCache, beside
// the sticky per-set device state and its retry, the original
// picture_local_unlocks and picture_local_retry.
interface UnlockCache {
  owner: string;
  revision: number;
  retry: number;
  owned: boolean;
}

export interface PictureUnlocks {
  // Whether a set's owning app is unlocked on this device or by the signed-in
  // account; the original EntityHostPictureSetOwned and ProfileScreen's
  // verified unlocked(app) predicate.
  owned: (app: string) => boolean;
}

export function pictureUnlockStore(host: PictureUnlockHost): PictureUnlocks {
  const caches: UnlockCache[] = pictureSets.map(() => ({
    owner: "",
    revision: 0,
    retry: 0,
    owned: false
  }));
  const localUnlocked: boolean[] = pictureSets.map(() => false);
  const localRetry: number[] = pictureSets.map(() => 0);

  // Original EntityHostLocalPictureSet: first use of the owning app on this
  // device, remembered in its marker file.
  function localUnlock(set: number): boolean {
    if (localUnlocked[set]) {
      return true;
    }
    const now = host.now();
    if (now < localRetry[set]) {
      return false;
    }
    localRetry[set] = now + UNLOCK_RETRY_MS;
    const app = pictureSets[set].app;
    const path = markerPath(host, app);
    if (app === contextApp(host) || host.installed(pictureSets[set].desktopId)) {
      localUnlocked[set] = true;
      if (path !== "") {
        host.markers.write(path, app);
        if (host.persist !== undefined) {
          host.persist();
        }
      }
    } else {
      const marker = path === "" ? undefined : host.markers.read(path);
      localUnlocked[set] = marker !== undefined && marker === app;
    }
    return localUnlocked[set];
  }

  // Original EntityHostPictureSetOwned: the device marker or the account's
  // record, answered from the device copy; a missing record is put only for
  // a real local unlock.
  function owned(app: string): boolean {
    const set = setForApp(app);
    if (set < 0) {
      return false;
    }
    const local = localUnlock(set);
    const session = host.account();
    if (session === undefined) {
      return local;
    }
    const cache = caches[set],
      now = host.now(),
      revision = host.revision();
    if (
      cache.owner === session.owner &&
      cache.revision === revision &&
      (cache.owned || now < cache.retry)
    ) {
      return local || cache.owned;
    }
    cache.owner = session.owner;
    cache.revision = revision;
    cache.retry = now + UNLOCK_RETRY_MS;
    cache.owned = false;
    const reply = host.records(unlockGetRequest(pictureSets[set].unlockId));
    const parsed = parseUnlockGet(reply, app);
    if (parsed.status === "done") {
      cache.owned = parsed.owned;
      return local || cache.owned;
    }
    if (!local || parsed.status !== "missing") {
      return local;
    }
    cache.owned = parseUnlockPut(
      host.records(unlockPutRequest(pictureSets[set].unlockId, app))
    );
    return local || cache.owned;
  }
  return { owned };
}
