import { native } from "ziran";
import type { ClientId } from "ziran/mesh/client-id";
import type { AccountKeys, KeyProvider } from "ziran/mesh/keys";
import type { BoundSession, Transport } from "ziran/mesh/login";

export interface BackupRequestAuth {
  origin: string;
  keys: AccountKeys;
  provider: KeyProvider;
  client: () => ClientId;
  now: () => number;
  current: () => boolean;
  twoFactor: string;
  session?: { value?: BoundSession };
}

type BackupRequest = { method: "GET" | "DELETE" } | { method: "POST"; body: string };

export type BackupRequestResult =
  | { state: "ready"; stored: boolean; updatedAt?: number }
  | { state: "pending" | "cancelled" }
  | { state: "error"; error: string };

export interface BackupRequestOperation {
  poll: () => BackupRequestResult;
  cancel: () => BackupRequestResult;
}

export const startBackupRequest: (
  auth: BackupRequestAuth,
  request: BackupRequest,
  transport: Transport
) => BackupRequestOperation = native("entity.startBackupRequest");
