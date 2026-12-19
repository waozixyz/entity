import { native } from "ziran";
import type { Options, Result } from "ziran/argon2id/derive";
import type { Recovery } from "ziran/mesh/recovery";
import type { KeyProvider } from "ziran/mesh/keys";
import type { RecoveryKeys } from "./backup";

// Providers copy inputs before returning. Importing this contract binds no service.
export interface Derivation {
  start: (password: number[], salt: number[], options: Options) => Result;
  poll: (id: number) => Result;
  cancel: (id: number) => Result;
}

export type BackupResult =
  | { state: "pending" }
  | { state: "sealed"; text: string; verifier?: string }
  | { state: "opened"; recovery: Recovery }
  | { state: "cancelled" }
  | { state: "error"; error: string };

export interface BackupOperation {
  poll: () => BackupResult;
  cancel: () => BackupResult;
}

export const failedBackup: (error: string) => BackupOperation =
  native("entity.failedBackup");
export const deriveBackup: (
  password: string,
  salt: string,
  provider: Derivation,
  finish: (keys: RecoveryKeys) => BackupResult
) => BackupOperation = native("entity.deriveBackup");
export const startSealBackup: (
  recovery: Recovery,
  password: string,
  provider: Derivation,
  random: () => string,
  online?: boolean
) => BackupOperation = native("entity.startSealBackup");
export const startOpenBackup: (
  text: string,
  password: string,
  provider: Derivation,
  keys: KeyProvider
) => BackupOperation = native("entity.startOpenBackup");
