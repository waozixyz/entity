import { native } from "ziran";
import type { Recovery, Recovered } from "ziran/mesh/recovery";
import type { KeyProvider } from "ziran/mesh/keys";

export type { Recovery, Recovered } from "ziran/mesh/recovery";

export interface RecoveryKeys {
  seal: number[];
  proof: string;
  verifier: string;
}

export interface Backup {
  salt: string;
  nonce: string;
  ciphertext: string;
  authenticated: string;
}

export const parseBackup: (input: string) => Backup | undefined =
  native("entity.parseBackup");
export const recoveryKeys: (material: number[]) => RecoveryKeys | undefined =
  native("entity.recoveryKeys");
export const sealBackup: (
  recovery: Recovery,
  derived: RecoveryKeys,
  salt: string,
  nonce: string
) => string | undefined = native("entity.sealBackup");
export const openBackup: (
  backup: Backup,
  derived: RecoveryKeys,
  provider: KeyProvider
) => Recovered = native("entity.openBackup");
