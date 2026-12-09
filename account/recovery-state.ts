import { signal } from "ziran/ui";
import type { Derivation } from "../../../../modules/mesh/backup-operation";
import type { KeyProvider } from "../../../../modules/mesh/keys";
import type { Picker, Result } from "../../../../modules/files/text";
import { parseBackup } from "../../../../modules/mesh/backup";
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
}

export const recoveryAvailable = signal(false),
  recoveryPhase = signal("form"),
  recoveryError = signal(""),
  signOutBackupSaved = signal(false);
export const backupPassword = signal(""),
  backupRepeat = signal(""),
  backupFile = signal(""),
  restoredOwner = signal("");
let services: RecoveryServices | undefined,
  session = accountSession();
let exporting: AccountBackup | undefined, restoring: AccountRestore | undefined;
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
  if (fileId && services !== undefined) {
    services.files.cancel(fileId);
  }
  fileId = 0;
  returnToSignOut = false;
  exporting = undefined;
  restoring = undefined;
  session = undefined;
  sealed = "";
  name = "";
  input = "";
  backupPassword.value = "";
  backupRepeat.value = "";
  backupFile.value = "";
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
  if (
    services === undefined ||
    session === undefined ||
    !current() ||
    recoveryPhase.value !== "form"
  ) {
    return;
  }
  recoveryError.value = "";
  if (accountAction.value === "backup") {
    exporting = prepareAccountBackup(
      session.store,
      session.owner,
      backupPassword.value,
      backupRepeat.value,
      services.derivation,
      services.random,
      session.current
    );
  } else if (accountAction.value === "restore") {
    if (!input) {
      error("format", "form");
      return;
    }
    restoring = prepareAccountRestore(
      session.store,
      session.owner,
      input,
      backupPassword.value,
      services.derivation,
      services.keys,
      session.current
    );
  } else {
    return;
  }
  backupPassword.value = "";
  backupRepeat.value = "";
  recoveryPhase.value = "deriving";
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
    recoveryPhase.value === "committing"
  );
}

export function pollRecovery(): boolean {
  if (!current()) {
    return true;
  }
  if (services === undefined) {
    return false;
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
        sealed = "";
        exporting = undefined;
        recoveryPhase.value = "saved";
        if (returnToSignOut) {
          dismissRecovery();
        }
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
