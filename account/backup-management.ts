import { signal } from "ziran/ui";
import { normalizeTwoFactorCode } from "../../../../modules/mesh/auth";
import type { BackupRequestOperation } from "../../../../modules/mesh/backup-online";
import type { AccountKeys } from "../../../../modules/mesh/keys";
import { now } from "../../../../modules/time/time";
import { accountSession, onAccountCancel, refreshAccount } from "./state";

export interface OnlineBackupManagement {
  request: (
    method: "GET" | "DELETE",
    origin: string,
    keys: AccountKeys,
    twoFactor: string,
    current: () => boolean
  ) => BackupRequestOperation;
  clearSession: () => void;
}

export const remoteBackupStored = signal(""),
  remoteBackupBusy = signal(false),
  remoteBackupError = signal(""),
  remoteBackupConfirm = signal(false),
  remoteBackupCode = signal("");

let provider: OnlineBackupManagement | undefined,
  origin = "",
  nextCheck = 0,
  active: BackupRequestOperation | undefined,
  method: "GET" | "DELETE" = "GET";

export function backupCodeRequired(error: string): boolean {
  return (
    error === "two-factor" ||
    error === "two-factor-invalid" ||
    error === "two-factor-rate-limit"
  );
}

function reset(originValue = "") {
  if (active !== undefined) {
    active.cancel();
    active = undefined;
  }
  if (provider !== undefined) {
    provider.clearSession();
  }
  origin = originValue;
  nextCheck = 0;
  remoteBackupStored.value = "";
  remoteBackupBusy.value = false;
  remoteBackupConfirm.value = false;
  remoteBackupError.value = "";
  remoteBackupCode.value = "";
}

onAccountCancel(() => reset());

export function connectBackupManagement(value: OnlineBackupManagement) {
  reset();
  provider = value;
}

function start(
  next: "GET" | "DELETE",
  currentOrigin: () => string,
  activeDialog: () => boolean
) {
  const target = origin;
  if (
    !target ||
    currentOrigin() !== target ||
    !activeDialog() ||
    active !== undefined
  ) {
    return;
  }
  refreshAccount();
  const remote = provider,
    selected = accountSession();
  if (remote === undefined || selected === undefined || origin !== target) {
    return;
  }
  nextCheck = now() + 60;
  const snapshot = selected.store.read();
  if (
    !snapshot.ok ||
    snapshot.keys === undefined ||
    snapshot.keys.accountId !== selected.owner
  ) {
    remoteBackupError.value = "changed";
    return;
  }
  method = next;
  const code = normalizeTwoFactorCode(remoteBackupCode.value);
  if (backupCodeRequired(remoteBackupError.value) && !code) {
    return;
  }
  active = remote.request(next, target, snapshot.keys, code, () => {
    if (!selected.current() || !activeDialog() || currentOrigin() !== target) {
      return false;
    }
    const latest = selected.store.read();
    return (
      latest.ok &&
      latest.keys !== undefined &&
      latest.keys.accountId === selected.owner &&
      latest.context === snapshot.context
    );
  });
  remoteBackupCode.value = "";
  remoteBackupError.value = "";
  remoteBackupBusy.value = true;
}

export function pauseBackupStatus() {
  remoteBackupCode.value = "";
  if (active !== undefined) {
    active.cancel();
    active = undefined;
    remoteBackupBusy.value = false;
    nextCheck = 0;
  }
}

export function manageOnlineBackup(
  action: "check" | "confirm" | "remove" | "cancel",
  currentOrigin: () => string,
  activeDialog: () => boolean
) {
  if (
    !origin ||
    origin !== currentOrigin() ||
    !activeDialog() ||
    active !== undefined
  ) {
    return;
  }
  if (action === "cancel") {
    remoteBackupConfirm.value = false;
    remoteBackupError.value = "";
    remoteBackupCode.value = "";
  } else if (action === "check") {
    start("GET", currentOrigin, activeDialog);
  } else if (action === "confirm" && remoteBackupStored.value === "present") {
    remoteBackupConfirm.value = true;
  } else if (
    action === "remove" &&
    remoteBackupConfirm.value &&
    remoteBackupStored.value === "present"
  ) {
    start("DELETE", currentOrigin, activeDialog);
  }
}

export function pollBackupManagement(
  currentOrigin: () => string,
  activeDialog: () => boolean
): boolean {
  if (provider === undefined || !activeDialog()) {
    return false;
  }
  const target = currentOrigin(),
    changed = origin !== target;
  if (changed) {
    reset(target);
  }
  if (active !== undefined) {
    const result = active.poll();
    if (result.state === "pending") {
      return false;
    }
    active = undefined;
    remoteBackupBusy.value = false;
    nextCheck = now() + 60;
    if (result.state === "ready") {
      remoteBackupStored.value = result.stored ? "present" : "absent";
      remoteBackupConfirm.value = false;
    } else if (result.state === "error") {
      const challenge = backupCodeRequired(result.error);
      remoteBackupError.value = challenge
        ? result.error
        : method === "DELETE"
          ? "remove"
          : "status";
      if (method === "DELETE" && !challenge) {
        // Check the node again before offering another removal after an ambiguous reply.
        remoteBackupStored.value = "";
        remoteBackupConfirm.value = false;
      }
    }
    return true;
  }
  if (
    origin &&
    !remoteBackupConfirm.value &&
    !backupCodeRequired(remoteBackupError.value) &&
    now() >= nextCheck
  ) {
    start("GET", currentOrigin, activeDialog);
    return true;
  }
  return changed;
}
