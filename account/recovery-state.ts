import { signal } from "ziran/ui";
import { normalizeTwoFactorCode } from "../../../../modules/mesh/auth";
import { startOpenBackup } from "../../../../modules/mesh/backup-operation";
import type {
  BackupOperation,
  Derivation
} from "../../../../modules/mesh/backup-operation";
import type { OnlineSaveOperation } from "../../../../modules/mesh/backup-online";
import type { AccountKeys, KeyProvider } from "../../../../modules/mesh/keys";
import type { Picker, Result } from "../../../../modules/files/text";
import { parseBackup } from "../../../../modules/mesh/backup";
import { profile } from "../profile/state";
import { backupCodeRequired, pauseBackupStatus } from "./backup-management";
import { prepareAccountBackup, prepareAccountRestore } from "./backup";
import type { AccountBackup, AccountRestore } from "./backup";
import {
  accountSession,
  accountAction,
  requestAccount,
  cancelAccount,
  onAccountCancel,
  refreshAccount,
  beginAccountChange,
  keepLocalProfile
} from "./state";

export interface RecoveryServices {
  derivation: Derivation;
  keys: KeyProvider;
  random: () => string;
  files: {
    openText: (picker: Picker, maxBytes: number) => Result;
    saveText: (picker: Picker, name: string, text: string) => Result;
    poll: (id: number) => Result;
    cancel: (id: number) => Result;
  };
  online?: {
    open: (origin: string, account: string, password: string) => BackupOperation;
    save: (
      origin: string,
      keys: AccountKeys,
      text: string,
      verifier: string,
      twoFactor: string,
      current: () => boolean
    ) => OnlineSaveOperation;
  };
}

export const recoveryAvailable = signal(false),
  recoveryPhase = signal("form"),
  recoveryError = signal(""),
  signOutBackupSaved = signal(false);
export const backupPassword = signal(""),
  backupRepeat = signal(""),
  backupFile = signal(""),
  restoredOwner = signal("");
export const onlineAvailable = signal(false),
  onlineRestore = signal(false),
  backupAccount = signal(""),
  twoFactorRequired = signal(false),
  backupTwoFactor = signal("");
let services: RecoveryServices | undefined,
  session = accountSession();
let exporting: AccountBackup | undefined, restoring: AccountRestore | undefined;
let uploading: OnlineSaveOperation | undefined,
  uploadNode = "";
let sealed = "",
  name = "",
  input = "",
  fileId = 0,
  returnToSignOut = false;

function clear() {
  if (exporting !== undefined) {
    exporting.cancel();
  }
  if (restoring !== undefined) {
    restoring.cancel();
  }
  if (uploading !== undefined) {
    uploading.cancel();
  }
  if (fileId && services !== undefined) {
    services.files.cancel(fileId);
  }
  fileId = 0;
  returnToSignOut = false;
  exporting = undefined;
  restoring = undefined;
  uploading = undefined;
  uploadNode = "";
  session = undefined;
  sealed = "";
  name = "";
  input = "";
  backupPassword.value = "";
  backupRepeat.value = "";
  backupFile.value = "";
  backupAccount.value = "";
  backupTwoFactor.value = "";
  twoFactorRequired.value = false;
  onlineRestore.value = false;
  restoredOwner.value = "";
  recoveryPhase.value = "form";
  recoveryError.value = "";
  signOutBackupSaved.value = false;
}

onAccountCancel(clear);

export function connectRecovery(value: RecoveryServices) {
  cancelAccount();
  services = value;
  recoveryAvailable.value = true;
  onlineAvailable.value = value.online !== undefined;
}

export function recoveryNode(): string {
  const value = profile.value;
  return value.nodes[value.preferred] ?? "";
}

export function selectRestoreSource(online: boolean) {
  if (recoveryPhase.value !== "form" || onlineRestore.value === online) {
    return;
  }
  onlineRestore.value = online;
  recoveryError.value = "";
  backupPassword.value = "";
  backupFile.value = "";
  backupAccount.value = "";
  input = "";
}

export function openRecovery(mode: string, fromSignOut = false) {
  if (services === undefined || (mode !== "backup" && mode !== "restore")) {
    return;
  }
  const previous = fromSignOut ? accountSession() : undefined;
  if (fromSignOut && (mode !== "backup" || accountAction.value !== "sign-out")) {
    return;
  }
  requestAccount(mode);
  if (accountAction.value !== mode) {
    return;
  }
  session = accountSession();
  if (
    session === undefined ||
    (mode === "backup" && session.owner === "") ||
    (fromSignOut && (previous === undefined || !previous.current()))
  ) {
    cancelAccount();
    return;
  }
  returnToSignOut = fromSignOut;
}

export function dismissRecovery() {
  const selected = session;
  if (!returnToSignOut || selected === undefined || !selected.current()) {
    cancelAccount();
    return;
  }
  const saved = recoveryPhase.value === "saved";
  requestAccount("sign-out");
  if (!selected.current()) {
    cancelAccount();
    return;
  }
  if (accountAction.value === "sign-out") {
    signOutBackupSaved.value = saved;
  }
}

function current(): boolean {
  if (session !== undefined && session.current()) {
    return true;
  }
  cancelAccount();
  return false;
}

function error(value: string, phase: string) {
  recoveryError.value = value;
  recoveryPhase.value = phase;
}

export function chooseBackup(picker: Picker) {
  if (
    services === undefined ||
    !current() ||
    accountAction.value !== "restore" ||
    recoveryPhase.value !== "form"
  ) {
    return;
  }
  recoveryError.value = "";
  const result = services.files.openText(picker, 17000);
  if (result.state === "started") {
    input = "";
    backupFile.value = "";
    fileId = result.id;
    recoveryPhase.value = "opening";
  } else if (result.state === "error") {
    error(result.error, "form");
  } else if (result.state !== "cancelled") {
    error("protocol", "form");
  }
}

export function prepareRecovery() {
  const provider = services,
    selected = session;
  if (
    provider === undefined ||
    selected === undefined ||
    !current() ||
    recoveryPhase.value !== "form"
  ) {
    return;
  }
  recoveryError.value = "";
  if (accountAction.value === "backup") {
    pauseBackupStatus();
    exporting = prepareAccountBackup(
      selected.store,
      selected.owner,
      backupPassword.value,
      backupRepeat.value,
      provider.derivation,
      provider.random,
      selected.current,
      provider.online !== undefined
    );
  } else if (accountAction.value === "restore") {
    const remote = provider.online,
      online = onlineRestore.value,
      origin = online ? recoveryNode() : "",
      password = backupPassword.value;
    if (online && (remote === undefined || !origin)) {
      error("node", "form");
      return;
    }
    if (!online && !input) {
      error("format", "form");
      return;
    }
    restoring =
      online && remote !== undefined
        ? prepareAccountRestore(
            selected.store,
            selected.owner,
            () => remote.open(origin, backupAccount.value, password),
            () => selected.current() && recoveryNode() === origin
          )
        : prepareAccountRestore(
            selected.store,
            selected.owner,
            () => startOpenBackup(input, password, provider.derivation, provider.keys),
            selected.current
          );
  } else {
    return;
  }
  backupPassword.value = "";
  backupRepeat.value = "";
  recoveryPhase.value = "deriving";
  pollRecovery();
}

export function saveOnlineBackup() {
  const remote = services === undefined ? undefined : services.online,
    selected = session;
  if (
    remote === undefined ||
    selected === undefined ||
    exporting === undefined ||
    recoveryPhase.value !== "ready"
  ) {
    return;
  }
  refreshAccount();
  if (!current()) {
    return;
  }
  const prepared = exporting.poll(),
    account = selected.store.read();
  if (
    prepared.state !== "ready" ||
    !account.ok ||
    account.keys === undefined ||
    account.keys.accountId !== selected.owner
  ) {
    error("changed", "form");
    return;
  }
  const origin = recoveryNode();
  if (!origin || prepared.verifier === undefined) {
    error("node", "ready");
    return;
  }
  const code = normalizeTwoFactorCode(backupTwoFactor.value);
  if (twoFactorRequired.value) {
    if (uploadNode !== origin) {
      backupTwoFactor.value = "";
      twoFactorRequired.value = false;
      error("changed", "ready");
      return;
    }
    if (!code) {
      return;
    }
  }
  uploadNode = origin;
  uploading = remote.save(
    origin,
    account.keys,
    prepared.text,
    prepared.verifier,
    code,
    () => {
      if (!selected.current() || recoveryNode() !== origin) {
        return false;
      }
      const latest = selected.store.read();
      return (
        latest.ok &&
        latest.keys !== undefined &&
        latest.keys.accountId === selected.owner &&
        latest.context === account.context
      );
    }
  );
  backupTwoFactor.value = "";
  recoveryError.value = "";
  recoveryPhase.value = "uploading";
  pollRecovery();
}

export function saveBackup(picker: Picker) {
  if (
    services === undefined ||
    exporting === undefined ||
    recoveryPhase.value !== "ready"
  ) {
    return;
  }
  refreshAccount();
  if (!current()) {
    return;
  }
  const prepared = exporting.poll();
  if (prepared.state !== "ready") {
    error(prepared.state === "error" ? prepared.error : "changed", "form");
    return;
  }
  sealed = prepared.text;
  name = prepared.name;
  recoveryError.value = "";
  const result = services.files.saveText(picker, name, sealed);
  if (result.state === "started") {
    fileId = result.id;
    recoveryPhase.value = "saving";
  } else if (result.state === "error") {
    error(result.error, "ready");
  } else if (result.state !== "cancelled") {
    error("protocol", "ready");
  }
}

export function restoreBackup() {
  if (restoring === undefined || recoveryPhase.value !== "confirm") {
    return;
  }
  refreshAccount();
  if (!current()) {
    return;
  }
  const prepared = restoring;
  beginAccountChange(
    () => {
      recoveryError.value = "";
      recoveryPhase.value = "committing";
      return prepared.commit(keepLocalProfile.value);
    },
    (changed) => {
      if (!changed.ok && restoring === prepared) {
        error(changed.error, "confirm");
      }
    }
  );
}

export function recoveryBusy(): boolean {
  return (
    recoveryPhase.value === "opening" ||
    recoveryPhase.value === "deriving" ||
    recoveryPhase.value === "saving" ||
    recoveryPhase.value === "uploading" ||
    recoveryPhase.value === "committing"
  );
}

function savedBackup() {
  sealed = "";
  exporting = undefined;
  twoFactorRequired.value = false;
  recoveryPhase.value = "saved";
  if (returnToSignOut) {
    dismissRecovery();
  }
}

export function pollRecovery(): boolean {
  if (!current()) {
    return true;
  }
  if (services === undefined) {
    return false;
  }
  if (uploading !== undefined) {
    if (uploadNode !== recoveryNode()) {
      uploading.cancel();
      uploading = undefined;
      twoFactorRequired.value = false;
      error("changed", "ready");
      return true;
    }
    const result = uploading.poll();
    if (result.state === "pending") {
      return false;
    }
    uploading = undefined;
    if (result.state === "saved") {
      savedBackup();
    } else if (result.state === "error") {
      twoFactorRequired.value =
        twoFactorRequired.value || backupCodeRequired(result.error);
      error(result.error, "ready");
    } else {
      recoveryPhase.value = "ready";
    }
    return true;
  }
  if (fileId) {
    const result = services.files.poll(fileId);
    if (result.state === "pending") {
      return false;
    }
    if (result.state === "started") {
      services.files.cancel(fileId);
    }
    fileId = 0;
    if (!current()) {
      return true;
    }
    const saving = recoveryPhase.value === "saving";
    if (result.state === "error") {
      error(result.error, saving ? "ready" : "form");
    } else if (result.state === "cancelled") {
      recoveryPhase.value = saving ? "ready" : "form";
    } else if (result.state === "done") {
      if (saving) {
        savedBackup();
      } else if (parseBackup(result.text) === undefined) {
        error("format", "form");
      } else {
        input = result.text;
        backupFile.value = result.name;
        recoveryPhase.value = "form";
      }
    } else {
      error("protocol", saving ? "ready" : "form");
    }
    return true;
  }
  if (recoveryPhase.value !== "deriving") {
    return false;
  }
  if (exporting !== undefined) {
    const result = exporting.poll();
    if (result.state === "pending") {
      return false;
    }
    if (result.state === "ready") {
      sealed = result.text;
      name = result.name;
      recoveryPhase.value = "ready";
    } else {
      error(result.state === "error" ? result.error : "cancelled", "form");
      exporting = undefined;
    }
    return true;
  }
  if (restoring !== undefined) {
    const result = restoring.poll();
    if (result.state === "pending") {
      return false;
    }
    if (result.state === "ready") {
      restoredOwner.value = result.owner;
      recoveryPhase.value = "confirm";
      input = "";
    } else {
      error(result.state === "error" ? result.error : "cancelled", "form");
      restoring = undefined;
    }
    return true;
  }
  error("protocol", "form");
  return true;
}
