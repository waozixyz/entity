import { viewport } from "ziran/ui";
import { t } from "../locale";
import { Dialog, DialogBody, DialogActions } from "../../../../modules/ui/dialog";
import type { Picker } from "../../../../modules/files/text";
import {
  accountAction,
  accountWriting,
  keepLocalProfile,
  cancelAccount
} from "./state";
import {
  recoveryPhase,
  recoveryError,
  backupPassword,
  backupRepeat,
  backupFile,
  restoredOwner,
  chooseBackup,
  prepareRecovery,
  saveBackup,
  restoreBackup,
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
    return t(props.locale(), "backup_error");
  }
  return (
    <Dialog
      id="entity-recovery"
      open={() => accountAction.value === "backup" || accountAction.value === "restore"}
      label={label}
      onCancel={cancelAccount}
      scrollable={true}
      width={() => Math.max(1, Math.min(440, viewport().width - 32))}
    >
      <h2>{label()}</h2>
      <DialogBody>
        <p role="alert" when={recoveryError.value !== ""}>
          {message()}
        </p>
        <div when={recoveryPhase.value === "form"} className="entity-recovery-form">
          <div when={accountAction.value === "restore"}>
            <button id="entity-backup-open" onClick={() => chooseBackup(picker(false))}>
              {t(props.locale(), "backup_open")}
            </button>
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
          onClick={cancelAccount}
        >
          {t(props.locale(), "cancel")}
        </button>
        <button
          id="entity-recovery-prepare"
          className="mui-filled"
          when={recoveryPhase.value === "form"}
          disabled={
            backupPassword.value === "" ||
            (accountAction.value === "restore" && backupFile.value === "")
          }
          onClick={prepareRecovery}
        >
          {t(
            props.locale(),
            accountAction.value === "backup" ? "backup_prepare" : "backup_unlock"
          )}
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
