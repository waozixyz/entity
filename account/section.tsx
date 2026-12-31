import { t } from "../locale";
import type { Element } from "ziran";
import {
  accountsAvailable,
  accountStatus,
  accountOwner,
  accountError,
  accountLocked,
  accountWriting
} from "./state";
import { accountLocal, accountTemporary, signedInAccount } from "./temporary";
import { profileWriting } from "../profile/state";
import { Snackbar } from "ziran/mui/snackbar";
import { accountNotice } from "./known";
import {
  clearCreationReminder,
  dismissKeyReminder,
  enrolledHere,
  exporting,
  exportKey,
  importKey,
  keyReminderOpen,
  directPairingOffered,
  openAddDirectDevice,
  openPairDirectDevice,
  openAddDevice,
  openChangePassword,
  openPairDevice,
  pairingOffered,
  openSignIn,
  pairedUnknown,
  askDeleted,
  openDeleteAccount,
  openSignOut,
  openSignUp,
  openPin,
  openRestore,
  openUnlock,
  pinAvailable,
  pinEnabled,
  serverAvailable,
  wantDeviceKey
} from "./server";
import { keyPicker, ServerDialog } from "./server-view";
import {
  sharedAccountExplicit,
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

const signInIcon = "M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5M3 12h12M10 7l5 5-5 5";
const createIcon =
  "M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M19 8v6M16 11h6";
const keyIcon =
  "M15.5 7.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0M12.5 10.5V21M12.5 15h3M12.5 18h2";
const exportIcon = "M12 3v12M8 11l4 4 4-4M5 21h14";
const cloudIcon = "M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18M12 11v9M9 17l3 3 3-3";
const passwordIcon = "M6 11V8a6 6 0 0 1 12 0v3M5 11h14v10H5zM12 15v2";
const deleteIcon = "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5";
const signOutIcon = "M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5M9 12h12M16 7l5 5-5 5";
const deviceIcon = "M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1M11 18h2";
const pinIcon = "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4M9 16h.01M12 16h.01M15 16h.01";

export function AccountSection(props: {
  locale: () => number;
  heading?: boolean;
  appName?: string;
  actions?: Element;
}) {
  clearCreationReminder();
  const ready = () => accountStatus.value === "ok";
  const busy = () => accountWriting.value || profileWriting.value || exporting.value;
  const locked = () => ready() && accountLocked.value;
  const signed = () => ready() && signedInAccount.value !== "" && !accountLocked.value;
  const guest = () => ready() && signedInAccount.value === "";
  return (
    <section
      when={accountsAvailable.value}
      className="entity-account"
      onFrame={askDeleted}
      aria-label={t(props.locale(), "account")}
    >
      <h2 className="mui-h6" when={props.heading !== false}>
        {t(props.locale(), "account")}
      </h2>
      <p when={props.heading !== false && guest()}>
        {t(props.locale(), "account_guest")}
      </p>
      <p when={props.heading !== false && signed()}>
        {t(props.locale(), "account_local")}
      </p>
      <div when={guest() && !accountLocked.value && (!sharedAccountExplicit.value || accountOwner.value === "") && sharedAccountOwner.value !== ""}>
        <p>account.waozi.xyz</p>
        <p>{sharedAccountName.value}</p>
        <p className="entity-account-id">{sharedAccountOwner.value}</p>
        <div className="entity-account-actions">
          <button id="entity-shared-accept" disabled={busy()} onClick={acceptSharedAccount}>
            {sharedAccountExplicit.value
              ? signedInText(t(props.locale(), "continue_as"), sharedAccountName.value || sharedAccountOwner.value)
              : t(props.locale(), "sign_in")}
          </button>
          <button id="entity-shared-dismiss" disabled={busy()} onClick={dismissSharedAccount}>
            {t(props.locale(), "cancel")}
          </button>
        </div>
      </div>
      <div
        className="entity-account-actions"
        when={ready() && props.actions !== undefined}
      >
        {props.actions}
      </div>
      <div className="entity-account-actions" when={locked() && serverAvailable.value}>
        <p>{t(props.locale(), "locked_message")}</p>
        <button
          className="entity-account-action"
          id="entity-unlock"
          disabled={busy()}
          onClick={openUnlock}
        >
          <ActionIcon path={pinIcon} />
          <span>{t(props.locale(), "unlock")}</span>
        </button>
      </div>
      <div
        className="entity-account-actions"
        when={guest() && !accountLocked.value && serverAvailable.value}
      >
        <button
          className="entity-account-action"
          id="entity-sign-in"
          disabled={busy()}
          onClick={openSignIn}
        >
          <ActionIcon path={signInIcon} />
          <span>{t(props.locale(), "sign_in")}</span>
        </button>
        <button
          className="entity-account-action"
          id="entity-create-account"
          disabled={busy()}
          onClick={openSignUp}
        >
          <ActionIcon path={createIcon} />
          <span>{t(props.locale(), "account_create")}</span>
        </button>
        <button
          className="entity-account-action entity-account-text"
          id="entity-import-key"
          disabled={busy()}
          onClick={() => importKey(keyPicker(props.locale(), false))}
        >
          <ActionIcon path={keyIcon} />
          <span>{t(props.locale(), "key_import")}</span>
        </button>
        <button
          className="entity-account-action entity-account-text"
          id="entity-restore-copy-open"
          disabled={busy()}
          onClick={openRestore}
        >
          <ActionIcon path={cloudIcon} />
          <span>{t(props.locale(), "restore_copy")}</span>
        </button>
        <button
          className="entity-account-action entity-account-text"
          id="entity-pair-device"
          when={pairingOffered.value}
          disabled={busy()}
          onClick={openPairDevice}
        >
          <ActionIcon path={deviceIcon} />
          <span>{t(props.locale(), "pair_device")}</span>
        </button>
        <button
          className="entity-account-action entity-account-text"
          id="entity-direct-pair-device"
          when={directPairingOffered.value && accountOwner.value === ""}
          disabled={busy()}
          onClick={openPairDirectDevice}
        >
          <ActionIcon path={deviceIcon} />
          <span>{t(props.locale(), "pair_device")} · LAN</span>
        </button>
        <button
          className="entity-account-action entity-account-text"
          id="entity-delete-unnamed"
          when={accountTemporary.value && !accountLocal.value}
          disabled={busy()}
          onClick={openDeleteAccount}
        >
          <ActionIcon path={deleteIcon} />
          <span>{t(props.locale(), "delete_account")}</span>
        </button>
      </div>
      <div className="entity-account-group" when={signed() && serverAvailable.value}>
        <h3>{t(props.locale(), "account")}</h3>
        <div className="entity-account-actions">
          <button
            className="entity-account-action"
            id="entity-change-password"
            when={enrolledHere.value}
            disabled={busy()}
            onClick={openChangePassword}
          >
            <ActionIcon path={passwordIcon} />
            <span>{t(props.locale(), "change_password")}</span>
          </button>
          <button
            className="entity-account-action"
            id="entity-connect-account"
            when={!enrolledHere.value && !pairedUnknown.value}
            disabled={busy()}
            onClick={openSignUp}
          >
            <ActionIcon path={passwordIcon} />
            <span>{t(props.locale(), "set_password")}</span>
          </button>
          <button
            className="entity-account-action"
            id="entity-sign-out"
            disabled={busy()}
            onClick={openSignOut}
          >
            <ActionIcon path={signOutIcon} />
            <span>{t(props.locale(), "account_sign_out")}</span>
          </button>
          <button
            className="entity-account-action"
            id="entity-delete-account"
            disabled={busy()}
            onClick={openDeleteAccount}
          >
            <ActionIcon path={deleteIcon} />
            <span>{t(props.locale(), "delete_account")}</span>
          </button>
        </div>
      </div>
      <div className="entity-account-group" when={signed() && serverAvailable.value}>
        <h3>{t(props.locale(), "device_group")}</h3>
        <div className="entity-account-actions" onFrame={wantDeviceKey}>
          <button
            className="entity-account-action"
            id="entity-device-pin"
            when={pinAvailable.value || pinEnabled.value}
            disabled={busy()}
            onClick={openPin}
          >
            <ActionIcon path={pinIcon} />
            <span>
              {t(props.locale(), "device_pin")} ·{" "}
              {t(props.locale(), pinEnabled.value ? "pin_on" : "pin_off_state")}
            </span>
          </button>
          <button
            className="entity-account-action"
            id="entity-add-device"
            when={pairingOffered.value}
            disabled={busy()}
            onClick={openAddDevice}
          >
            <ActionIcon path={deviceIcon} />
            <span>{t(props.locale(), "add_device")}</span>
          </button>
          <button
            className="entity-account-action"
            id="entity-direct-add-device"
            when={directPairingOffered.value}
            disabled={busy()}
            onClick={openAddDirectDevice}
          >
            <ActionIcon path={deviceIcon} />
            <span>{t(props.locale(), "add_device")} · LAN</span>
          </button>
          <button
            className="entity-account-action"
            id="entity-export-key"
            disabled={busy()}
            onClick={() => exportKey(keyPicker(props.locale(), true))}
          >
            <ActionIcon path={exportIcon} />
            <span>{t(props.locale(), "export_key")}</span>
          </button>
          <p className="entity-account-note">{t(props.locale(), "export_note")}</p>
        </div>
      </div>
      <ServerDialog locale={props.locale} appName={props.appName} />
      <AccountNotices locale={props.locale} />
    </section>
  );
}

/** What an account action reports, on every page that offers one. */
export function AccountNotices(props: { locale: () => number }) {
  const ready = () => accountStatus.value === "ok";
  const signed = () => ready() && signedInAccount.value !== "" && !accountLocked.value;
  const error = () =>
    accountError.value !== "" ? accountError.value : accountStatus.value;
  return (
    <div>
      <Snackbar
        id="entity-account-notice"
        open={() => accountNotice.value !== ""}
        message={() =>
          signedInText(t(props.locale(), "signed_in_as"), accountNotice.value)
        }
        closeLabel={() => t(props.locale(), "close")}
        onClose={() => {
          accountNotice.value = "";
        }}
      />
      <Snackbar
        id="entity-account-error"
        open={() => error() !== "ok" && error() !== "pending"}
        message={() =>
          t(
            props.locale(),
            error() === "changed"
              ? "account_changed"
              : error() === "write"
                ? "account_write_error"
                : "account_read_error"
          )
        }
        closeLabel={() => t(props.locale(), "close")}
        autoHideDuration={8000}
      />
      <Snackbar
        id="entity-key-reminder"
        open={() => signed() && keyReminderOpen.value}
        message={() => t(props.locale(), "key_reminder")}
        closeLabel={() => t(props.locale(), "close")}
        action={() => t(props.locale(), "save")}
        onAction={() => exportKey(keyPicker(props.locale(), true))}
        onClose={dismissKeyReminder}
        autoHideDuration={8000}
      />
      <Snackbar
        id="entity-shared-account-error"
        open={() => ready() && sharedAccountError.value}
        message={() => t(props.locale(), "account_write_error")}
        closeLabel={() => t(props.locale(), "close")}
        action={() => t(props.locale(), "save")}
        onAction={retrySharedAccount}
        autoHideDuration={0}
      />
    </div>
  );
}
