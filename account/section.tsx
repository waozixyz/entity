import { t } from "../locale";
import { viewport, type Element } from "ziran";
import { Dialog } from "ziran/ui/dialog";
import {
  accountsAvailable,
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
import { signedInAccount } from "./temporary";
import { recoveryAvailable, openRecovery, signOutBackupSaved } from "./recovery-state";
import { profileWriting } from "../profile/state";
import { Snackbar } from "ziran/mui/snackbar";
import { accountNotice } from "./known";
import {
  sharedAccountOwner,
  sharedAccountName,
  sharedAccountError,
  acceptSharedAccount,
  dismissSharedAccount,
  retrySharedAccount
} from "./shared-browser";
import "./account.css";

function signedInText(phrase: string, name: string): string {
  const at = phrase.indexOf("%s");
  return at < 0
    ? phrase + " " + name
    : phrase.slice(0, at) + name + phrase.slice(at + 2);
}

function ActionIcon(props: { path: string }) {
  return (
    <svg width={22} height={22} viewBox="0 0 24 24" aria-hidden={true}>
      <path
        d={props.path}
        fill="none"
        stroke="currentColor"
        stroke-width={1.8}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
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
      <p when={props.heading !== false && ready() && signedInAccount.value === ""}>
        {t(props.locale(), "account_guest")}
      </p>
      <p when={props.heading !== false && ready() && signedInAccount.value !== ""}>
        {t(props.locale(), "account_local")}
      </p>
      <p
        id="entity-account-error"
        role="alert"
        when={error() !== "ok" && error() !== "pending"}
      >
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
          <button disabled={busy()} onClick={acceptSharedAccount}>
            {t(props.locale(), "sign_in")}
          </button>
          <button disabled={busy()} onClick={dismissSharedAccount}>
            {t(props.locale(), "cancel")}
          </button>
        </div>
      </div>
      <div when={ready() && sharedAccountError.value}>
        <p role="alert">{t(props.locale(), "account_write_error")}</p>
        <button disabled={busy()} onClick={retrySharedAccount}>
          {t(props.locale(), "save")}
        </button>
      </div>
      <div
        className="entity-account-actions"
        when={ready() && props.actions !== undefined}
      >
        {props.actions}
      </div>
      <div className="entity-account-actions" when={ready()}>
        <button
          when={signedInAccount.value === ""}
          className="entity-account-action"
          id="entity-create-account"
          disabled={busy()}
          onClick={() => requestAccount("create")}
        >
          <ActionIcon path="M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M19 8v6M16 11h6" />
          <span>{t(props.locale(), "account_create")}</span>
        </button>
        <button
          className="entity-account-action"
          id="entity-backup-account"
          disabled={busy()}
          when={recoveryAvailable.value && signedInAccount.value !== ""}
          onClick={() => openRecovery("backup")}
        >
          <ActionIcon path="M6 18a4.5 4.5 0 0 1-.7-8.94A7 7 0 0 1 19 10a4 4 0 0 1-1 8M12 21V11m-4 4 4-4 4 4" />
          <span>{t(props.locale(), "backup_title")}</span>
        </button>
        <button
          className="entity-account-action"
          id="entity-restore-account"
          disabled={busy()}
          when={recoveryAvailable.value && signedInAccount.value === ""}
          onClick={() => openRecovery("restore")}
        >
          <ActionIcon path="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5M3 12h12M10 7l5 5-5 5" />
          <span>{t(props.locale(), "sign_in")}</span>
        </button>
        <button
          className="entity-account-action"
          id="entity-sign-out"
          disabled={busy()}
          when={signedInAccount.value !== ""}
          onClick={() => requestAccount("sign-out")}
        >
          <ActionIcon path="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5M9 12h12M16 7l5 5-5 5" />
          <span>{t(props.locale(), "account_sign_out")}</span>
        </button>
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
