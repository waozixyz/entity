import { t } from "../locale";
import { viewport, type Element } from "ziran";
import { Dialog } from "ziran/ui/dialog";
import {
  accountsAvailable,
  accountOwner,
  accountStatus,
  accountError,
  accountWriting,
  accountAction,
  requestAccount,
  createAccount,
  signOut,
  cancelAccount
} from "./state";
import { RecoveryDialog } from "./recovery-view";
import { recoveryAvailable, openRecovery, signOutBackupSaved } from "./recovery-state";
import { profileWriting } from "../profile/state";
import { Snackbar } from "ziran/mui/snackbar";
import { accountNotice } from "./known";
import { sharedAccountOwner, sharedAccountName, sharedAccountError, acceptSharedAccount, dismissSharedAccount, retrySharedAccount } from "./shared-browser";
import "./account.css";

function signedInText(phrase: string, name: string): string {
  const at = phrase.indexOf("%s");
  return at < 0
    ? phrase + " " + name
    : phrase.slice(0, at) + name + phrase.slice(at + 2);
}

export function AccountSection(props: {
  locale: () => number;
  heading?: boolean;
  actions?: Element;
}) {
  const ready = () => accountStatus.value === "ok";
  const busy = () => accountWriting.value || profileWriting.value;
  const error = () =>
    accountError.value !== "" ? accountError.value : accountStatus.value;
  return (
    <section
      when={accountsAvailable.value}
      className="entity-account"
      aria-label={t(props.locale(), "account")}
    >
      <h2 className="mui-h6" when={props.heading !== false}>
        {t(props.locale(), "account")}
      </h2>
      <p when={props.heading !== false && ready() && accountOwner.value === ""}>
        {t(props.locale(), "account_guest")}
      </p>
      <p when={props.heading !== false && ready() && accountOwner.value !== ""}>
        {t(props.locale(), "account_local")}
      </p>
      <p id="entity-account-error" role="alert" when={error() !== "ok" && error() !== "pending"}>
        {t(
          props.locale(),
          error() === "changed"
            ? "account_changed"
            : error() === "write"
              ? "account_write_error"
              : "account_read_error"
        )}
      </p>
      <div when={ready() && sharedAccountOwner.value !== ""}>
        <p>account.waozi.xyz</p>
        <p>{sharedAccountName.value}</p>
        <code>{sharedAccountOwner.value}</code>
        <div className="entity-account-actions">
          <button disabled={busy()} onClick={acceptSharedAccount}>{t(props.locale(), "sign_in")}</button>
          <button disabled={busy()} onClick={dismissSharedAccount}>{t(props.locale(), "cancel")}</button>
        </div>
      </div>
      <div when={ready() && sharedAccountError.value}>
        <p role="alert">{t(props.locale(), "account_write_error")}</p>
        <button disabled={busy()} onClick={retrySharedAccount}>{t(props.locale(), "save")}</button>
      </div>
      <div className="entity-account-actions" when={ready()}>
        <button
          when={accountOwner.value === ""}
          id="entity-create-account"
          disabled={busy()}
          onClick={() => requestAccount("create")}
        >
          {t(props.locale(), "account_create")}
        </button>
        <button
          id="entity-backup-account"
          disabled={busy()}
          when={recoveryAvailable.value && accountOwner.value !== ""}
          onClick={() => openRecovery("backup")}
        >
          {t(props.locale(), "backup_title")}
        </button>
        <button
          id="entity-restore-account"
          disabled={busy()}
          when={recoveryAvailable.value && accountOwner.value === ""}
          onClick={() => openRecovery("restore")}
        >
          {t(props.locale(), "sign_in")}
        </button>
        <button
          id="entity-sign-out"
          disabled={busy()}
          when={accountOwner.value !== ""}
          onClick={() => requestAccount("sign-out")}
        >
          {t(props.locale(), "account_sign_out")}
        </button>
      </div>
      <div
        className="entity-account-actions"
        when={ready() && props.actions !== undefined}
      >
        {props.actions}
      </div>
      <Dialog
        id="entity-account-confirm"
        open={() =>
          accountAction.value === "create" || accountAction.value === "sign-out"
        }
        onCancel={cancelAccount}
        closeLabel={() => t(props.locale(), "close")}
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
              : signOutBackupSaved.value
                ? "backup_saved"
                : "account_sign_out_message"
          )}
        </p>
        <button
          id="entity-sign-out-backup"
          className="entity-dialog-wide"
          disabled={busy()}
          when={
            accountAction.value === "sign-out" &&
            recoveryAvailable.value &&
            !signOutBackupSaved.value
          }
          onClick={() => openRecovery("backup", true)}
        >
          {t(props.locale(), "backup_title")}
        </button>
        <div className="ziran-dialog-actions">
          <button
            id="entity-account-cancel"
            disabled={accountWriting.value}
            onClick={cancelAccount}
          >
            {t(props.locale(), "cancel")}
          </button>
          <button
            className="mui-filled"
            id="entity-account-confirm-action"
            disabled={busy()}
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
      <Snackbar
        id="entity-account-notice"
        open={() => accountNotice.value !== ""}
        message={() =>
          signedInText(t(props.locale(), "signed_in_as"), accountNotice.value)
        }
        action={() => t(props.locale(), "close")}
        autoHideDuration={4000}
        onClose={() => {
          accountNotice.value = "";
        }}
      />
    </section>
  );
}
