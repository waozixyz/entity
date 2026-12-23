import { native, randomId } from "ziran";
import { generate, publicKey, sign as signAccount, verify } from "ziran/mldsa44/keys";
import type { AccountKeys } from "ziran/mesh/keys";
import { login } from "ziran/mesh/http";
import type { BoundSession } from "ziran/mesh/login";
import { recordRequest } from "./download";
import type { DocumentStorage } from "ziran/storage/documents";
import type { AccountSyncStore } from "./inbe-store";
import type { SyncPolicy } from "./inbe-wire";
import { now } from "ziran/time/time";
import { formatUtc } from "ziran/time/utc";
import { parseRfc3339 } from "ziran/time/rfc3339";
import { clientIdentity } from "ziran/mesh/client-id";
import {
  start as startHttp,
  poll as pollHttp,
  cancel as cancelHttp
} from "ziran/http/text";
import type { BlobReadAuthorizationOperation } from "ziran/mesh/blob";

export type { AccountSyncStore, Exchange, Request, Upload } from "./inbe-store";

const accountKeys = { generate, publicKey, sign: signAccount, verify };

export interface AccountSync {
  frame: () => void;
  /** When frame() has work again, in Date.now() milliseconds; 0 is every frame. */
  due: () => number;
  request: () => void;
  stop: () => void;
  session: () => BoundSession | undefined;
  // The argument selects the blob storage namespace. Authorization uses this
  // sync's original inbe app, account, session and held device identity. Without
  // an action it reads the blob; storing sends exactly the bytes of that address.
  authorizeBlob: (
    appId: "entity" | "inbe",
    address: string,
    action?: "store" | "trash" | "restore"
  ) => BlobReadAuthorizationOperation | undefined;
}

const start: (
  origin: string,
  keys: AccountKeys,
  storage: DocumentStorage,
  store: AccountSyncStore,
  current: () => boolean,
  change: (failed: boolean, refreshed: boolean) => void,
  policy: SyncPolicy,
  deps: unknown
) => AccountSync = native("entity.inbeAccountSync");

export function accountSync(
  origin: string,
  keys: AccountKeys,
  storage: DocumentStorage,
  store: AccountSyncStore,
  current: () => boolean,
  change: (failed: boolean, refreshed: boolean) => void,
  policy: SyncPolicy
): AccountSync {
  return start(origin, keys, storage, store, current, change, policy, {
    clientRecord: clientIdentity(storage, randomId),
    login,
    records: recordRequest,
    now,
    formatUtc,
    parseRfc3339,
    deviceKeys: accountKeys,
    accountKeys,
    blobTransport: { start: startHttp, poll: pollHttp, cancel: cancelHttp }
  });
}
