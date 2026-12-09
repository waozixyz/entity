import { t } from "../locale";
import { accountAction } from "./state";
import { onlineAvailable, recoveryNode, recoveryPhase } from "./recovery-state";
import {
  manageOnlineBackup,
  pollBackupManagement,
  remoteBackupBusy,
  remoteBackupCode,
  remoteBackupConfirm,
  remoteBackupError,
  remoteBackupStored
} from "./backup-management";

export function OnlineBackupManagementView(props: { locale: () => number }) {
  function active(): boolean {
    return (
      accountAction.value === "backup" &&
      recoveryPhase.value === "form" &&
      onlineAvailable.value
    );
  }
  function check() {
    manageOnlineBackup("check", recoveryNode, active);
  }
  function error() {
    return t(
      props.locale(),
      remoteBackupError.value === "remove"
        ? "account_write_error"
        : "backup_status_error"
    );
  }
  return (
    <div when={active()} onFrame={() => pollBackupManagement(recoveryNode, active)}>
      <div when={recoveryNode() !== ""}>
        <p className="entity-account-id">
          {t(props.locale(), "node_default")} · {recoveryNode()}
        </p>
        <p
          id="entity-online-backup-status"
          role="status"
          when={remoteBackupStored.value !== ""}
        >
          {t(
            props.locale(),
            remoteBackupStored.value === "present"
              ? "backup_saved"
              : "backup_online_absent"
          )}
        </p>
        <p role="status" when={remoteBackupBusy.value}>
          {t(props.locale(), "backup_working")}
        </p>
        <p
          role="alert"
          when={
            remoteBackupError.value !== "" && remoteBackupError.value !== "two-factor"
          }
        >
          {error()}
        </p>
        <div when={remoteBackupError.value === "two-factor"}>
          <label htmlFor="entity-backup-status-code">2FA</label>
          <input
            id="entity-backup-status-code"
            autocomplete="one-time-code"
            maxlength={6}
            value={remoteBackupCode.value}
            onInput={(value) => {
              remoteBackupCode.value = value;
            }}
          />
        </div>
        <button
          id="entity-online-backup-check"
          when={remoteBackupError.value !== "" && !remoteBackupConfirm.value}
          disabled={
            remoteBackupBusy.value ||
            (remoteBackupError.value === "two-factor" &&
              remoteBackupCode.value.length !== 6)
          }
          onClick={check}
        >
          {t(props.locale(), "backup_online_check")}
        </button>
        <button
          id="entity-online-backup-remove"
          when={remoteBackupStored.value === "present" && !remoteBackupConfirm.value}
          disabled={remoteBackupBusy.value}
          onClick={() => manageOnlineBackup("confirm", recoveryNode, active)}
        >
          {t(props.locale(), "backup_online_remove")}
        </button>
        <div when={remoteBackupConfirm.value}>
          <p>
            {t(props.locale(), "backup_online_remove")}
            {"?"}
          </p>
          <button
            id="entity-online-backup-remove-confirm"
            disabled={
              remoteBackupBusy.value ||
              (remoteBackupError.value === "two-factor" &&
                remoteBackupCode.value.length !== 6)
            }
            onClick={() => manageOnlineBackup("remove", recoveryNode, active)}
          >
            {t(props.locale(), "backup_online_remove")}
          </button>
          <button
            id="entity-online-backup-remove-cancel"
            disabled={remoteBackupBusy.value}
            onClick={() => manageOnlineBackup("cancel", recoveryNode, active)}
          >
            {t(props.locale(), "cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
