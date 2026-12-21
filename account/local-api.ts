// Account selection and offline recovery only. Importing this entry starts no
// profile sync, HTTP operation, shared-browser bridge or peer discovery.
import { accountStore as store } from "./store";
import { openKeyFile as openFile } from "./key-file";
import { startSealBackup as seal } from "./encrypted/backup-operation";

export type {
  AccountStore,
  AccountRead,
  AccountChange,
  AccountOperation,
  Selection,
} from "./store";
export type {
  BackupOperation,
  BackupResult,
  Derivation,
} from "./encrypted/backup-operation";
export const accountStore = store;
export const openKeyFile = openFile;
export const startSealBackup = seal;
