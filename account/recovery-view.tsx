import { viewport } from "ziran/ui";
import { normalizeTwoFactorCode } from "../../../../modules/mesh/auth";
import { OnlineBackupManagementView } from "./backup-management-view";
import { remoteBackupConfirm } from "./backup-management";
import { t } from "../locale";
import { Dialog, DialogBody, DialogActions } from "../../../../modules/ui/dialog";
import type { Picker } from "../../../../modules/files/text";
import { accountAction, accountWriting, keepLocalProfile } from "./state";
import {
  recoveryPhase,
  recoveryError,
  backupPassword,
  backupRepeat,
  backupFile,
  backupAccount,
  backupTwoFactor,
  onlineAvailable,
  onlineRestore,
  twoFactorRequired,
  restoredOwner,
  chooseBackup,
  selectRestoreSource,
  recoveryNode,
  prepareRecovery,
  saveBackup,
  saveOnlineBackup,
  restoreBackup,
  dismissRecovery,
  recoveryBusy,
  pollRecovery
} from "./recovery-state";

export function RecoveryDialog(props: { locale: () => number }) {
  function label(): string {
    return t(
      props.locale(),
      accountAction.value === "backup" ? "backup_title" : "restore_title"
    );
  }
  function picker(save: boolean): Picker {
    return {
      title: label(),
      confirm: t(props.locale(), save ? "save" : "backup_open"),
      cancel: t(props.locale(), "cancel"),
      types: [
        "application/pgp-keys",
        "application/octet-stream",
        "application/json",
        "text/plain"
      ]
    };
  }
  function message(): string {
    if (recoveryError.value === "changed") {
      return t(props.locale(), "account_changed");
    }
    if (recoveryError.value === "write") {
      return t(props.locale(), "account_write_error");
    }
    if (recoveryError.value === "two-factor-invalid") {
      return t(props.locale(), "backup_code_invalid");
    }
    if (recoveryError.value === "two-factor-rate-limit") {
      return t(props.locale(), "backup_code_wait");
    }
    if (onlineRestore.value || recoveryPhase.value === "ready") {
      if (
        recoveryError.value === "credentials" ||
        recoveryError.value === "account-reference"
      ) {
        return t(props.locale(), "account_read_error");
      }
      return t(
        props.locale(),
        accountAction.value === "restore" ? "read_error" : "save_error"
      );
    }
    return t(props.locale(), "backup_error");
  }
  return (
    <Dialog
      id="entity-recovery"
      open={() => accountAction.value === "backup" || accountAction.value === "restore"}
      label={label}
      onCancel={dismissRecovery}
      scrollable={true}
      width={() => Math.max(1, Math.min(440, viewport().width - 32))}
    >
      <h2>{label()}</h2>
      <DialogBody>
        <p
          role="alert"
          when={recoveryError.value !== "" && recoveryError.value !== "two-factor"}
        >
          {message()}
        </p>
        <OnlineBackupManagementView locale={props.locale} />
        <div
          when={recoveryPhase.value === "form" && !remoteBackupConfirm.value}
          className="entity-recovery-form"
        >
          <div when={accountAction.value === "restore"}>
            <button
              id="entity-backup-open"
              onClick={() => {
                selectRestoreSource(false);
                chooseBackup(picker(false));
              }}
            >
              {t(props.locale(), "backup_open")}
            </button>
            <button
              id="entity-backup-open-online"
              when={onlineAvailable.value && recoveryNode() !== ""}
              aria-pressed={onlineRestore.value}
              onClick={() => selectRestoreSource(true)}
            >
              {t(props.locale(), "restore_title")} · {t(props.locale(), "node_default")}
            </button>
            <div when={onlineRestore.value}>
              <p className="entity-account-id">{recoveryNode()}</p>
              <label htmlFor="entity-backup-reference">
                {t(props.locale(), "account")} (@ · ID)
              </label>
              <input
                id="entity-backup-reference"
                autocomplete="username"
                maxlength={80}
                value={backupAccount.value}
                onInput={(value) => {
                  backupAccount.value = value;
                }}
              />
            </div>
            <p
              id="entity-backup-file"
              className="entity-account-id"
              when={backupFile.value !== ""}
            >
              {backupFile.value}
            </p>
          </div>
          <label htmlFor="entity-backup-password">
            {t(props.locale(), "backup_password")}
          </label>
          <input
            id="entity-backup-password"
            type="password"
            autocomplete={
              accountAction.value === "backup" ? "new-password" : "current-password"
            }
            maxlength={511}
            value={backupPassword.value}
            onInput={(value) => {
              backupPassword.value = value;
            }}
          />
          <div when={accountAction.value === "backup"}>
            <p>{t(props.locale(), "backup_policy")}</p>
            <label htmlFor="entity-backup-repeat">
              {t(props.locale(), "backup_repeat")}
            </label>
            <input
              id="entity-backup-repeat"
              type="password"
              autocomplete="new-password"
              maxlength={511}
              value={backupRepeat.value}
              onInput={(value) => {
                backupRepeat.value = value;
              }}
            />
          </div>
        </div>
        <p id="entity-recovery-busy" role="status" when={recoveryBusy()}>
          {t(props.locale(), "backup_working")}
        </p>
        <div when={recoveryBusy()} onFrame={pollRecovery} />
        <p role="status" when={recoveryPhase.value === "ready"}>
          {t(props.locale(), "backup_ready")}
        </p>
        <div
          when={
            recoveryPhase.value === "ready" &&
            onlineAvailable.value &&
            recoveryNode() !== ""
          }
        >
          <p className="entity-account-id">
            {t(props.locale(), "node_default")} · {recoveryNode()}
          </p>
          <div when={twoFactorRequired.value}>
            <label htmlFor="entity-backup-two-factor">2FA</label>
            <input
              id="entity-backup-two-factor"
              autocomplete="one-time-code"
              maxlength={32}
              type="password"
              value={backupTwoFactor.value}
              onInput={(value) => {
                backupTwoFactor.value = value;
              }}
            />
          </div>
        </div>
        <p role="status" when={recoveryPhase.value === "saved"}>
          {t(props.locale(), "backup_saved")}
        </p>
        <div when={recoveryPhase.value === "confirm"}>
          <p>{t(props.locale(), "backup_confirm")}</p>
          <p id="entity-recovered-owner" className="entity-account-id">
            {restoredOwner.value}
          </p>
          <label>
            <input
              id="entity-restore-keep-profile"
              type="checkbox"
              checked={keepLocalProfile.value}
              onChange={(value) => {
                keepLocalProfile.value = value;
              }}
            />
            {t(props.locale(), "account_keep_profile")}
          </label>
        </div>
      </DialogBody>
      <DialogActions>
        <button
          id="entity-recovery-cancel"
          disabled={accountWriting.value}
          onClick={dismissRecovery}
        >
          {t(props.locale(), "cancel")}
        </button>
        <button
          id="entity-recovery-prepare"
          className="mui-filled"
          when={recoveryPhase.value === "form" && !remoteBackupConfirm.value}
          disabled={
            backupPassword.value === "" ||
            (accountAction.value === "restore" &&
              (onlineRestore.value
                ? backupAccount.value === ""
                : backupFile.value === ""))
          }
          onClick={prepareRecovery}
        >
          {t(
            props.locale(),
            accountAction.value === "backup" ? "backup_prepare" : "backup_unlock"
          )}
        </button>
        <button
          id="entity-backup-save-online"
          when={
            recoveryPhase.value === "ready" &&
            onlineAvailable.value &&
            recoveryNode() !== ""
          }
          disabled={
            twoFactorRequired.value && !normalizeTwoFactorCode(backupTwoFactor.value)
          }
          onClick={saveOnlineBackup}
        >
          {t(props.locale(), "save")} · {t(props.locale(), "node_default")}
        </button>
        <button
          id="entity-backup-save"
          className="mui-filled"
          when={recoveryPhase.value === "ready"}
          onClick={() => saveBackup(picker(true))}
        >
          {t(props.locale(), "save")}
        </button>
        <button
          id="entity-restore-confirm"
          className="mui-filled"
          when={recoveryPhase.value === "confirm"}
          onClick={restoreBackup}
        >
          {t(props.locale(), "restore_title")}
        </button>
      </DialogActions>
    </Dialog>
  );
}
