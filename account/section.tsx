import { t } from "../locale";
import { viewport } from "ziran/ui";
import { Dialog } from "../../../../modules/ui/dialog";
import {
  accountsAvailable,
  accountOwner,
  accountStatus,
  accountAction,
  keepLocalProfile,
  requestAccount,
  createAccount,
  signOut,
  cancelAccount
} from "./state";
import { RecoveryDialog } from "./recovery-view";
import { recoveryAvailable, openRecovery } from "./recovery-state";
import "./account.css";

export function AccountSection(props: { locale: () => number }) {
  return (
    <section
      when={accountsAvailable.value}
      className="entity-account"
      aria-label={t(props.locale(), "account")}
    >
      <h2 className="mui-h6">{t(props.locale(), "account")}</h2>
      <p when={accountOwner.value === ""}>{t(props.locale(), "account_guest")}</p>
      <p when={accountOwner.value !== ""}>{t(props.locale(), "account_local")}</p>
      <p
        id="entity-account-owner"
        className="entity-account-id"
        when={accountOwner.value !== ""}
      >
        {accountOwner.value}
      </p>
      <p role="alert" when={accountStatus.value !== "ok"}>
        {t(
          props.locale(),
          accountStatus.value === "changed"
            ? "account_changed"
            : accountStatus.value === "write"
              ? "account_write_error"
              : "account_read_error"
        )}
      </p>
      <div className="entity-account-actions">
        <button
          when={accountOwner.value === ""}
          id="entity-create-account"
          onClick={() => requestAccount("create")}
        >
          {t(props.locale(), "account_create")}
        </button>
        <button
          id="entity-backup-account"
          when={recoveryAvailable.value && accountOwner.value !== ""}
          onClick={() => openRecovery("backup")}
        >
          {t(props.locale(), "backup_title")}
        </button>
        <button
          id="entity-restore-account"
          when={recoveryAvailable.value}
          onClick={() => openRecovery("restore")}
        >
          {t(props.locale(), "restore_title")}
        </button>
        <button
          id="entity-sign-out"
          when={accountOwner.value !== ""}
          onClick={() => requestAccount("sign-out")}
        >
          {t(props.locale(), "account_sign_out")}
        </button>
      </div>
      <Dialog
        id="entity-account-confirm"
        open={() =>
          accountAction.value === "create" || accountAction.value === "sign-out"
        }
        onCancel={cancelAccount}
        width={() => Math.min(440, viewport().width - 32)}
        label={() =>
          t(
            props.locale(),
            accountAction.value === "create" ? "account_create" : "account_sign_out"
          )
        }
      >
        <h2>
          {t(
            props.locale(),
            accountAction.value === "create" ? "account_create" : "account_sign_out"
          )}
        </h2>
        <p>
          {t(
            props.locale(),
            accountAction.value === "create"
              ? "account_create_message"
              : "account_sign_out_message"
          )}
        </p>
        <label when={accountAction.value === "create"}>
          <input
            id="entity-keep-profile"
            type="checkbox"
            checked={keepLocalProfile.value}
            onChange={(value) => {
              keepLocalProfile.value = value;
            }}
          />
          {t(props.locale(), "account_keep_profile")}
        </label>
        <div className="entity-account-actions">
          <button id="entity-account-cancel" onClick={cancelAccount}>
            {t(props.locale(), "cancel")}
          </button>
          <button
            className="mui-filled"
            id="entity-account-confirm-action"
            onClick={() => {
              if (accountAction.value === "create") {
                createAccount();
              } else {
                signOut();
              }
            }}
          >
            {t(
              props.locale(),
              accountAction.value === "create" ? "account_create" : "account_sign_out"
            )}
          </button>
        </div>
      </Dialog>
      <RecoveryDialog locale={props.locale} />
    </section>
  );
}
