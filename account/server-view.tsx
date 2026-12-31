import { viewport } from "ziran";
import type { Picker } from "ziran/files/text";
import { Snackbar } from "ziran/mui/snackbar";
import { Dialog, DialogActions, DialogBody } from "ziran/ui/dialog";
import { t } from "../locale";
import { pinLimits } from "./pin";
import { qrDrawing } from "./qr";
import { accountAction, accountWriting, cancelAccount, guestDewNote } from "./state";
import { signedInAccount } from "./temporary";
import {
  backFromPairing,
  backToSignIn,
  openRestore,
  submitRestore,
  confirmPairing,
  openCameraSettings,
  openPairDevice,
  pairingOffered,
  pairCamera,
  pairCameraReason,
  pairCode,
  pairDirect,
  pairComparison,
  pairInput,
  pairServer,
  pairLeaving,
  pairPreview,
  pairState,
  submitPairCode,
  closeServer,
  leaveServer,
  stayPairing,
  deletionRunning,
  codeInput,
  disablePin,
  keyReminder,
  knownServer,
  downloadKeyAgain,
  forgotPin,
  openPinRecovery,
  pinConfirmInput,
  pinFailures,
  pinLimit,
  pinLimitInput,
  pinInput,
  pinNewInput,
  submitPinChange,
  submitPinSetup,
  submitUnlock,
  confirmImport,
  confirmKeyFile,
  confirmDeleteAccount,
  confirmRestoreAccount,
  keepDeleted,
  confirmSignOut,
  dismissNotice,
  importedId,
  importServer,
  importKey,
  keyFileName,
  keyPasswordInput,
  nameText,
  newPasswordInput,
  originText,
  passwordInput,
  revealedField,
  serverBusy,
  serverError,
  serverNotice,
  serverScreen,
  submitChangePassword,
  submitCode,
  submitKeyPassword,
  submitSignIn,
  submitSignUp,
  settingPassword,
  usernameLocked
} from "./server";

const errorKeys: { [error: string]: string } = {
  origin: "error_origin",
  name: "error_name",
  "username-invalid": "error_name",
  "password-text": "error_password_text",
  password: "error_password",
  "rate-limit": "backup_code_wait",
  "two-factor-rate-limit": "backup_code_wait",
  "two-factor-invalid": "backup_code_invalid",
  unavailable: "error_unavailable",
  "username-taken": "error_username_taken",
  "username-reserved": "error_username_taken",
  "username-premium": "error_username_premium",
  "username-mismatch": "error_username_mismatch",
  "password-exists": "error_password_exists",
  "no-password": "error_no_password",
  "wrong-key": "error_wrong_key",
  expired: "error_expired",
  "file-password": "error_file_password",
  "file-read": "error_file_read",
  "file-write": "save_error",
  changed: "account_changed",
  write: "account_write_error",
  read: "account_read_error",
  "pin-format": "error_pin_format",
  "pin-mismatch": "error_pin_mismatch",
  "pin-attempt": "account_write_error",
  device: "error_device",
  locked: "locked_message",
  "pair-code": "error_pair_code",
  pair: "error_pair"
};

function insert(text: string, value: string): string {
  const at = text.indexOf("%s");
  return at < 0 ? text : text.slice(0, at) + value + text.slice(at + 2);
}

function errorText(locale: number, error: string, app: string): string {
  if (error === "pin-backup") return t(locale, "key_reminder");
  if (error === "format") return insert(t(locale, "error_format"), app);
  if (error === "pin") {
    if (!pinLimit.value) return t(locale, "error_pin_unlimited");
    const left = Math.max(0, pinLimit.value - pinFailures.value);
    return insert(t(locale, "error_pin"), String(left));
  }
  const key = errorKeys[error];
  return t(locale, key !== undefined ? key : "error_node");
}

export function keyPicker(locale: number, save: boolean): Picker {
  return {
    title: t(locale, save ? "export_key" : "key_import"),
    confirm: t(locale, save ? "save" : "key_import"),
    cancel: t(locale, "cancel"),
    // Phones report different types for .key files, so opening shows every file.
    types: ["application/octet-stream", save ? "text/plain" : "*/*"]
  };
}

function PasswordField(props: {
  id: string;
  label: () => string;
  locale: () => number;
  value: () => string;
  onInput: (value: string) => void;
  autocomplete: string;
  numeric?: boolean;
}) {
  return (
    <div className="entity-field">
      <label htmlFor={props.id}>{props.label()}</label>
      <div className="entity-field-control">
        <input
          id={props.id}
          type={revealedField.value === props.id ? "text" : "password"}
          autocomplete={props.autocomplete}
          inputmode={props.numeric === true ? "numeric" : undefined}
          maxlength={1024}
          value={props.value()}
          onInput={props.onInput}
        />
        <button
          className="entity-field-reveal"
          type="button"
          aria-controls={props.id}
          aria-pressed={revealedField.value === props.id}
          aria-label={t(
            props.locale(),
            props.numeric ? (revealedField.value === props.id ? "hide" : "show") :
              (revealedField.value === props.id ? "hide_password" : "show_password")
          )}
          onClick={() => {
            revealedField.value = revealedField.value === props.id ? "" : props.id;
          }}
        >
          <svg width={22} height={22} viewBox="0 0 24 24" aria-hidden={true}>
            <path
              d={revealedField.value === props.id
                ? "M3 3l18 18M9 5.5a11 11 0 0 1 3-.5c6.5 0 10 7 10 7a18 18 0 0 1-3.1 4.2M6 6.8A18 18 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5-1.4M9.9 9.9a3 3 0 0 0 4.2 4.2"
                : "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0z"}
              fill="none" stroke="currentColor" stroke-width={1.8}
              stroke-linecap="round" stroke-linejoin="round"
            />
          </svg>
        </button>
      </div>
    </div>
  );
}

function TextField(props: {
  id: string;
  label: () => string;
  value: () => string;
  onInput: (value: string) => void;
  autocomplete: string;
  readonly?: () => boolean;
  maxlength: number;
}) {
  return (
    <div className="entity-field">
      <label htmlFor={props.id}>{props.label()}</label>
      <input
        id={props.id}
        autocomplete={props.autocomplete}
        maxlength={props.maxlength}
        readonly={props.readonly !== undefined && props.readonly()}
        value={props.value()}
        onInput={props.onInput}
      />
    </div>
  );
}

function title(locale: number, app: string): string {
  const screen = serverScreen.value;
  const keys: { [screen: string]: string } = {
    "sign-in": "sign_in",
    restore: "restore_copy",
    "sign-up": "account_create",
    "need-key": "need_key_title",
    "key-password": "key_import",
    import: "key_import",
    "key-check": "key_check",
    "two-factor": "two_factor_title",
    "change-password": "change_password",
    "sign-out": "sign_out_title",
    delete: "delete_account",
    deleted: "account_deleted",
    "pin-setup": "pin_setup_title",
    "pin-change": "pin_change_title",
    unlock: "unlock_title",
    "pin-recovery": "pin_recovery_title",
    "pair-show": "add_device",
    "pair-scan": "pair_device"
  };
  const offered =
    screen === "import" && importedId.value !== "" && keyFileName.value === "";
  const key =
    screen === "sign-up" && settingPassword.value
      ? "set_password"
      : offered
        ? "sign_in"
        : keys[screen];
  return insert(t(locale, key !== undefined ? key : "account"), app);
}

// The six comparison digits, split in two groups for reading aloud.
function digits(value: string): string {
  return value.length === 6 ? value.slice(0, 3) + " " + value.slice(3) : value;
}

function PairingCode(props: { locale: () => number }) {
  const qrPixels = () => {
    // Nothing is drawn before a code exists; the viewport may not exist yet.
    if (pairCode.value === "") {
      return 1;
    }
    const drawing = qrDrawing(pairCode.value, "M");
    const size = drawing === undefined ? 1 : drawing.size;
    const available = Math.max(
      1,
      Math.min(Math.min(440, viewport().width - 32) - 74, viewport().height - 300)
    );
    return size * Math.max(1, Math.floor(Math.min(288, available) / (size * 2)) * 2);
  };
  const drawing = () => qrDrawing(pairCode.value, "M");
  const size = () => {
    const value = drawing();
    return value === undefined ? 1 : value.size;
  };
  const path = () => {
    const value = drawing();
    return value === undefined ? "" : value.path;
  };
  return (
    <div className="entity-pair-code" when={pairCode.value !== "" && pairState.value === "pending" && pairComparison.value === ""}>
      <div className="entity-account-qr" style={"width:" + (qrPixels() + 26) + "px"}>
        <svg
          id="entity-pair-qr"
          width={qrPixels()}
          height={qrPixels()}
          shape-rendering="crispEdges"
          viewBox={"0 0 " + size() + " " + size()}
          role="img"
          aria-label={t(props.locale(), "pair_code")}
        >
          <rect width={size()} height={size()} fill="#ffffff" />
          <path d={path()} fill="#000000" />
        </svg>
      </div>
    </div>
  );
}

function Comparison(props: { locale: () => number }) {
  return (
    <div className="entity-pair-compare" when={pairComparison.value !== ""}>
      <p>{t(props.locale(), "pair_compare")}</p>
      <p id="entity-pair-digits" className="entity-pair-digits" dir="ltr">
        {digits(pairComparison.value)}
      </p>
    </div>
  );
}

function PinLimitField(props: { id: string; locale: () => number }) {
  return (
    <div className="entity-field">
      <label htmlFor={props.id}>{t(props.locale(), "pin_limit")}</label>
      <select
        id={props.id}
        value={String(pinLimitInput.value)}
        disabled={serverBusy.value || accountWriting.value}
        onChange={(value) => { pinLimitInput.value = Number(value); }}
      >
        {pinLimits.map((limit) => (
          <option key={String(limit)} value={String(limit)}>
            {limit ? String(limit) : t(props.locale(), "pin_off_state")}
          </option>
        ))}
      </select>
      <p className="entity-field-help" when={pinLimitInput.value > 0 && keyReminder.value}>
        {t(props.locale(), "key_reminder")} {t(props.locale(), "profile")} › {t(props.locale(), "export_key")}
      </p>
      <p className="entity-field-help" when={pinLimitInput.value > 0}>
        {insert(t(props.locale(), "pin_limit_note"), String(pinLimitInput.value))}
      </p>
    </div>
  );
}

export function ServerDialog(props: { locale: () => number; appName?: string }) {
  const app = props.appName ?? "Entity";
  const screen = (name: string) => () => serverScreen.value === name;
  const busy = () => serverBusy.value || accountWriting.value;
  const shown = () => accountAction.value === "server" && serverScreen.value !== "";
  const pairNotice = () => {
    const sending = screen("pair-show")(),
      receiving = screen("pair-scan")();
    if (receiving && pairState.value === "received") {
      return "pair_received";
    }
    return (sending && pairState.value === "pending" && pairComparison.value !== "") ||
      (receiving &&
        (pairState.value === "pending" || pairState.value === "confirmation-ready"))
      ? "pair_waiting"
      : "";
  };
  const origin = () => {
    const text = originText.value;
    const at = text.indexOf("://");
    return at >= 0 ? text.slice(at + 3) : text;
  };
  return (
    <div>
      <Dialog
        id="entity-server"
        open={shown}
        label={() => title(props.locale(), app)}
        closeLabel={() => t(props.locale(), "close")}
        onCancel={leaveServer}
        closedby={() => (pairState.value === "" ? "any" : "closerequest")}
        scrollable={true}
        width={() => Math.max(1, Math.min(440, viewport().width - 32))}
      >
        <h2>{title(props.locale(), app)}</h2>
        <p
          className="entity-server-origin"
          when={
            screen("need-key")() || screen("two-factor")() || screen("change-password")()
          }
        >
          {origin()}
        </p>
        <DialogBody>
          <p id="entity-guest-dew" when={screen("sign-in")() && guestDewNote() !== ""}>
            {guestDewNote()}
          </p>
          <form
            id="entity-password-sign-in"
            className="entity-server-form"
            when={screen("sign-in")()}
            onSubmit={(event: { submitted: () => void }) =>
              submitSignIn(event.submitted)
            }
          >
            <TextField
              id="entity-server-origin"
              label={() => t(props.locale(), "server")}
              value={() => originText.value}
              onInput={(value) => {
                originText.value = value;
              }}
              autocomplete="url"
              maxlength={256}
            />
            <TextField
              id="entity-server-name"
              label={() => t(props.locale(), "name_or_id")}
              value={() => nameText.value}
              onInput={(value) => {
                nameText.value = value;
              }}
              autocomplete="username"
              maxlength={128}
            />
            <PasswordField
              id="entity-server-password"
              label={() => t(props.locale(), "password")}
              locale={props.locale}
              value={() => passwordInput.value}
              onInput={(value) => {
                passwordInput.value = value;
              }}
              autocomplete="current-password"
            />
            <button
              id="entity-server-restore-hint"
              className="mui-text entity-account-link"
              type="button"
              disabled={busy()}
              onClick={openRestore}
            >
              {t(props.locale(), "restore_hint")}
            </button>
            <button
              id="entity-server-import"
              className="mui-text entity-account-link"
              type="button"
              disabled={busy()}
              onClick={() => importKey(keyPicker(props.locale(), false))}
            >
              {t(props.locale(), "key_import")}
            </button>
          </form>
          <form
            id="entity-restore-copy"
            className="entity-server-form"
            when={screen("restore")()}
            onSubmit={() => submitRestore()}
          >
            <TextField
              id="entity-restore-origin"
              label={() => t(props.locale(), "server")}
              value={() => originText.value}
              onInput={(value) => {
                originText.value = value;
              }}
              autocomplete="url"
              maxlength={256}
            />
            <TextField
              id="entity-restore-name"
              label={() => t(props.locale(), "name_or_id")}
              value={() => nameText.value}
              onInput={(value) => {
                nameText.value = value;
              }}
              autocomplete="username"
              maxlength={128}
            />
            <p id="entity-restore-name-help" className="entity-field-help">
              {t(props.locale(), "restore_name_help")}
            </p>
            <PasswordField
              id="entity-restore-password"
              label={() => t(props.locale(), "password")}
              locale={props.locale}
              value={() => passwordInput.value}
              onInput={(value) => {
                passwordInput.value = value;
              }}
              autocomplete="current-password"
            />
          </form>
          <form
            id="entity-sign-up-form"
            className="entity-server-form"
            when={screen("sign-up")()}
            onSubmit={() => submitSignUp()}
          >
            <div when={!knownServer.value}>
              <TextField
                id="entity-server-origin-new"
                label={() => t(props.locale(), "server")}
                value={() => originText.value}
                onInput={(value) => {
                  originText.value = value;
                }}
                autocomplete="url"
                maxlength={256}
              />
            </div>
            <TextField
              id="entity-server-username"
              label={() => t(props.locale(), "username")}
              value={() => nameText.value}
              readonly={() => usernameLocked.value}
              onInput={(value) => {
                nameText.value = value;
              }}
              autocomplete="username"
              maxlength={33}
            />
            <PasswordField
              id="entity-server-new-password"
              label={() => t(props.locale(), "password")}
              locale={props.locale}
              value={() => passwordInput.value}
              onInput={(value) => {
                passwordInput.value = value;
              }}
              autocomplete="new-password"
            />
          </form>
          <div className="entity-server-form" when={screen("need-key")()}>
            <p>{t(props.locale(), "need_key_message")}</p>
            <button
              id="entity-server-pair"
              className="mui-text entity-account-link"
              type="button"
              disabled={busy()}
              when={pairingOffered.value}
              onClick={openPairDevice}
            >
              {t(props.locale(), "pair_device")}
            </button>
          </div>
          <form
            id="entity-open-key-form"
            className="entity-server-form"
            when={screen("key-password")()}
            onSubmit={() => submitKeyPassword()}
          >
            <p className="entity-account-id">{keyFileName.value}</p>
            <PasswordField
              id="entity-key-password"
              label={() => t(props.locale(), "key_file_password")}
              locale={props.locale}
              value={() => keyPasswordInput.value}
              onInput={(value) => {
                keyPasswordInput.value = value;
              }}
              autocomplete="off"
            />
          </form>
          <p when={screen("key-check")()}>{t(props.locale(), "key_downloaded")}</p>
          <form
            id="entity-import-form"
            className="entity-server-form"
            when={screen("import")()}
            onSubmit={() => confirmImport()}
          >
            <p when={importedId.value === ""}>{insert(t(props.locale(), "import_choose"), app)}</p>
            <div
              when={importedId.value !== "" && keyFileName.value !== ""}
              className="entity-server-chosen"
            >
              <span>{t(props.locale(), "import_file")}</span>
              <strong>{keyFileName.value}</strong>
            </div>
            <div when={importedId.value !== ""} className="entity-field">
              <label htmlFor="entity-imported-id">{t(props.locale(), "account")}</label>
              <p id="entity-imported-id" className="entity-account-id">
                {importedId.value}
              </p>
            </div>
            <div when={importedId.value !== "" && importServer.value}>
              <TextField
                id="entity-import-origin"
                label={() => t(props.locale(), "server")}
                value={() => originText.value}
                onInput={(value) => {
                  originText.value = value;
                }}
                autocomplete="url"
                maxlength={256}
              />
            </div>
          </form>
          <form
            id="entity-two-factor-form"
            className="entity-server-form"
            when={screen("two-factor")()}
            onSubmit={() => submitCode()}
          >
            <TextField
              id="entity-server-code"
              label={() => t(props.locale(), "two_factor_code")}
              value={() => codeInput.value}
              onInput={(value) => {
                codeInput.value = value;
              }}
              autocomplete="one-time-code"
              maxlength={32}
            />
          </form>
          <form
            id="entity-change-password-form"
            className="entity-server-form"
            when={screen("change-password")()}
            onSubmit={() => submitChangePassword()}
          >
            <PasswordField
              id="entity-current-password"
              label={() => t(props.locale(), "current_password")}
              locale={props.locale}
              value={() => passwordInput.value}
              onInput={(value) => {
                passwordInput.value = value;
              }}
              autocomplete="current-password"
            />
            <PasswordField
              id="entity-changed-password"
              label={() => t(props.locale(), "new_password")}
              locale={props.locale}
              value={() => newPasswordInput.value}
              onInput={(value) => {
                newPasswordInput.value = value;
              }}
              autocomplete="new-password"
            />
          </form>
          <p when={screen("sign-out")()}>{t(props.locale(), "sign_out_kept")}</p>
          <p id="entity-restore-text" when={screen("deleted")()}>
            {t(props.locale(), "restore_question")}
          </p>
          <div id="entity-delete-text" when={screen("delete")()}>
            <p className="entity-server-origin">{origin()}</p>
            <p>{t(props.locale(), "delete_server")}</p>
            <p>{t(props.locale(), "delete_device")}</p>
            <p when={signedInAccount.value !== ""}>{t(props.locale(), "delete_others")}</p>
          </div>
          <form
            id="entity-pin-setup-form"
            className="entity-server-form"
            when={screen("pin-setup")()}
            onSubmit={() => submitPinSetup()}
          >
            <p>{insert(t(props.locale(), "pin_intro"), app)}</p>
            <PasswordField
              id="entity-pin-new"
              label={() => t(props.locale(), "pin")}
              locale={props.locale}
              value={() => pinNewInput.value}
              onInput={(value) => {
                pinNewInput.value = value;
              }}
              autocomplete="off"
              numeric={true}
            />
            <PasswordField
              id="entity-pin-confirm"
              label={() => t(props.locale(), "pin_confirm")}
              locale={props.locale}
              value={() => pinConfirmInput.value}
              onInput={(value) => {
                pinConfirmInput.value = value;
              }}
              autocomplete="off"
              numeric={true}
            />
            <PinLimitField id="entity-pin-limit" locale={props.locale} />
          </form>
          <form
            id="entity-pin-change-form"
            className="entity-server-form"
            when={screen("pin-change")()}
            onSubmit={() => submitPinChange()}
          >
            <PasswordField
              id="entity-pin-current"
              label={() => t(props.locale(), "pin_current")}
              locale={props.locale}
              value={() => pinInput.value}
              onInput={(value) => {
                pinInput.value = value;
              }}
              autocomplete="off"
              numeric={true}
            />
            <PasswordField
              id="entity-pin-next"
              label={() => t(props.locale(), "pin_new")}
              locale={props.locale}
              value={() => pinNewInput.value}
              onInput={(value) => {
                pinNewInput.value = value;
              }}
              autocomplete="off"
              numeric={true}
            />
            <PasswordField
              id="entity-pin-next-confirm"
              label={() => t(props.locale(), "pin_confirm")}
              locale={props.locale}
              value={() => pinConfirmInput.value}
              onInput={(value) => {
                pinConfirmInput.value = value;
              }}
              autocomplete="off"
              numeric={true}
            />
            <PinLimitField id="entity-pin-change-limit" locale={props.locale} />
          </form>
          <button
            id="entity-pin-off"
            className="entity-dialog-wide"
            when={screen("pin-change")()}
            disabled={busy() || pinInput.value === ""}
            onClick={disablePin}
          >
            {t(props.locale(), "turn_off_pin")}
          </button>
          <form
            id="entity-unlock-form"
            className="entity-server-form"
            when={screen("unlock")()}
            onSubmit={() => submitUnlock()}
          >
            <PasswordField
              id="entity-pin-unlock"
              label={() => t(props.locale(), "device_pin")}
              locale={props.locale}
              value={() => pinInput.value}
              onInput={(value) => {
                pinInput.value = value;
              }}
              autocomplete="off"
              numeric={true}
            />
          </form>
          <p when={screen("pin-recovery")()}>{t(props.locale(), "pin_recovery_message")}</p>
          <p when={pairDirect.value && pairComparison.value === ""}>
            {t(props.locale(), "pair_lan")}
          </p>
          <div className="entity-pair" when={screen("pair-show")()}>
            <p when={pairState.value === "pending" && pairComparison.value === ""}>
              {t(props.locale(), "pair_show_message")}
            </p>
            <p when={pairState.value === "completed"}>{t(props.locale(), "pair_sent")}</p>
            <PairingCode locale={props.locale} />
            <div
              className="entity-server-form"
              when={pairCode.value !== "" && pairState.value === "pending" && pairComparison.value === ""}
            >
              <TextField
                id="entity-pair-text"
                label={() => t(props.locale(), "pair_code")}
                value={() => pairCode.value}
                onInput={() => undefined}
                readonly={() => true}
                autocomplete="off"
                maxlength={640}
              />
            </div>
            <Comparison locale={props.locale} />
          </div>
          <div className="entity-pair" when={screen("pair-scan")()}>
            <p when={pairState.value === ""}>{t(props.locale(), "pair_scan_message")}</p>
            <img
              id="entity-pair-preview"
              className="entity-pair-preview"
              when={pairState.value === "" && pairPreview.value !== undefined}
              src={pairPreview.value}
              alt={t(props.locale(), "pair_code")}
            />
            <form
              id="entity-pair-form"
              className="entity-server-form"
              when={pairState.value === ""}
              onSubmit={() => submitPairCode()}
            >
              <TextField
                id="entity-pair-input"
                label={() => t(props.locale(), "pair_code")}
                value={() => pairInput.value}
                onInput={(value) => {
                  pairInput.value = value;
                  pairServer.value = "";
                }}
                autocomplete="off"
                maxlength={640}
              />
              <div when={pairServer.value !== ""} className="entity-field">
                <label htmlFor="entity-pair-server">{t(props.locale(), "server")}</label>
                <p id="entity-pair-server">{pairServer.value}</p>
              </div>
            </form>
            <Comparison locale={props.locale} />
          </div>
        </DialogBody>
        <DialogActions>
          <button
            id="entity-server-cancel"
            className="mui-outlined"
            disabled={accountWriting.value || deletionRunning()}
            when={
              !screen("need-key")() &&
              !screen("pair-scan")() &&
              !screen("key-check")() &&
              !screen("deleted")()
            }
            onClick={closeServer}
          >
            {t(props.locale(), pairState.value === "completed" ? "close" : "cancel")}
          </button>
          <button
            id="entity-key-again"
            className="mui-outlined"
            when={screen("key-check")()}
            onClick={downloadKeyAgain}
          >
            {t(props.locale(), "try_again")}
          </button>
          <button
            id="entity-key-found"
            className="mui-filled"
            when={screen("key-check")()}
            onClick={confirmKeyFile}
          >
            {t(props.locale(), "yes")}
          </button>
          <button
            id="entity-server-back"
            className="mui-outlined"
            disabled={busy()}
            when={screen("need-key")()}
            onClick={backToSignIn}
          >
            {t(props.locale(), "back_to_sign_in")}
          </button>
          <button
            id="entity-pair-back"
            className="mui-outlined"
            disabled={busy()}
            when={screen("pair-scan")()}
            onClick={backFromPairing}
          >
            {t(props.locale(), "back")}
          </button>
          <button
            id="entity-pair-continue"
            className="mui-filled"
            when={screen("pair-scan")() && pairState.value === ""}
            disabled={busy() || pairInput.value.trim() === ""}
            type="submit"
            form="entity-pair-form"
          >
            {t(props.locale(), "pair_continue")}
          </button>
          <button
            id="entity-pair-confirm"
            className="mui-filled"
            when={
              (screen("pair-show")() && pairState.value === "confirmation-ready") ||
              (screen("pair-scan")() && pairState.value === "received")
            }
            disabled={busy()}
            onClick={confirmPairing}
          >
            {t(props.locale(), "pair_confirm")}
          </button>
          <button
            id="entity-server-sign-in"
            className="mui-filled"
            when={screen("sign-in")()}
            disabled={busy() || nameText.value === "" || passwordInput.value === ""}
            type="submit"
            form="entity-password-sign-in"
          >
            {t(props.locale(), "sign_in")}
          </button>
          <button
            id="entity-server-restore"
            className="mui-filled"
            when={screen("restore")()}
            disabled={busy() || nameText.value === "" || passwordInput.value === ""}
            type="submit"
            form="entity-restore-copy"
          >
            {t(props.locale(), "restore_copy")}
          </button>
          <button
            id="entity-server-sign-up"
            className="mui-filled"
            when={screen("sign-up")()}
            disabled={busy() || nameText.value === "" || passwordInput.value === ""}
            type="submit"
            form="entity-sign-up-form"
          >
            {t(props.locale(), settingPassword.value ? "set_password" : "account_create")}
          </button>
          <button
            id="entity-server-need-key"
            className="mui-filled"
            when={screen("need-key")()}
            disabled={busy()}
            onClick={() => importKey(keyPicker(props.locale(), false))}
          >
            {t(props.locale(), "key_import")}
          </button>
          <button
            id="entity-server-key-password"
            className="mui-filled"
            when={screen("key-password")()}
            disabled={busy() || keyPasswordInput.value === ""}
            type="submit"
            form="entity-open-key-form"
          >
            {t(props.locale(), "key_import")}
          </button>
          <button
            id="entity-server-use-key"
            className="mui-filled"
            when={screen("import")() && importedId.value !== ""}
            disabled={busy()}
            type="submit"
            form="entity-import-form"
          >
            {t(props.locale(), "import_confirm")}
          </button>
          <button
            id="entity-server-verify"
            className="mui-filled"
            when={screen("two-factor")()}
            disabled={busy() || codeInput.value === ""}
            type="submit"
            form="entity-two-factor-form"
          >
            {t(props.locale(), "verify")}
          </button>
          <button
            id="entity-server-change"
            className="mui-filled"
            when={screen("change-password")()}
            disabled={
              busy() || passwordInput.value === "" || newPasswordInput.value === ""
            }
            type="submit"
            form="entity-change-password-form"
          >
            {t(props.locale(), "save_password")}
          </button>
          <button
            id="entity-server-sign-out"
            className="mui-filled"
            when={screen("sign-out")()}
            disabled={busy()}
            onClick={confirmSignOut}
          >
            {t(props.locale(), "account_sign_out")}
          </button>
          <button
            id="entity-keep-deleted"
            className="mui-outlined"
            when={screen("deleted")()}
            disabled={busy()}
            onClick={keepDeleted}
          >
            {t(props.locale(), "account_sign_out")}
          </button>
          <button
            id="entity-restore-account"
            className="mui-filled"
            when={screen("deleted")()}
            disabled={busy()}
            onClick={confirmRestoreAccount}
          >
            {t(props.locale(), "restore_account")}
          </button>
          <button
            id="entity-server-delete"
            className="mui-filled"
            when={screen("delete")()}
            disabled={busy()}
            onClick={confirmDeleteAccount}
          >
            {t(props.locale(), "delete_account")}
          </button>
          <button
            id="entity-pin-set"
            className="mui-filled"
            when={screen("pin-setup")()}
            disabled={
              busy() || (pinLimitInput.value > 0 && keyReminder.value) ||
              pinNewInput.value === "" ||
              pinConfirmInput.value === ""
            }
            type="submit"
            form="entity-pin-setup-form"
          >
            {t(props.locale(), "set_pin")}
          </button>
          <button
            id="entity-pin-save"
            className="mui-filled"
            when={screen("pin-change")()}
            disabled={
              busy() || (pinLimitInput.value > 0 && keyReminder.value) ||
              pinInput.value === "" ||
              ((pinNewInput.value === "" || pinConfirmInput.value === "") &&
                (pinNewInput.value !== pinConfirmInput.value || pinLimitInput.value === pinLimit.value))
            }
            type="submit"
            form="entity-pin-change-form"
          >
            {t(props.locale(), "save")}
          </button>
          <button
            id="entity-pin-forgot"
            when={screen("unlock")()}
            disabled={busy()}
            onClick={forgotPin}
          >
            {t(props.locale(), "forgot_pin")}
          </button>
          <button
            id="entity-pin-unlock-action"
            className="mui-filled"
            when={screen("unlock")()}
            disabled={busy() || pinInput.value === ""}
            type="submit"
            form="entity-unlock-form"
          >
            {t(props.locale(), "unlock")}
          </button>
          <button
            id="entity-pin-recovery-import"
            className="mui-filled"
            when={screen("pin-recovery")()}
            disabled={busy()}
            onClick={() => openPinRecovery(keyPicker(props.locale(), false))}
          >
            {t(props.locale(), "key_import")}
          </button>
        </DialogActions>
      </Dialog>
      <Snackbar
        id="entity-server-notice"
        open={() => serverNotice.value !== ""}
        message={() =>
          serverNotice.value === "" ? "" : t(props.locale(), serverNotice.value)
        }
        closeLabel={() => t(props.locale(), "close")}
        onClose={dismissNotice}
      />
      <Snackbar
        id="entity-server-error"
        open={() => accountAction.value === "server" && serverError.value !== ""}
        message={() => errorText(props.locale(), serverError.value, app)}
        closeLabel={() => t(props.locale(), "close")}
        autoHideDuration={8000}
        onClose={() => {
          serverError.value = "";
          // A key saved from the profile page has no page of its own to close.
          if (serverScreen.value === "") {
            cancelAccount();
          }
        }}
      />
      <Dialog
        id="entity-pair-leave"
        open={() => shown() && pairLeaving.value}
        label={() => title(props.locale(), app)}
        closeLabel={() => t(props.locale(), "close")}
        onCancel={stayPairing}
        width={() => Math.max(1, Math.min(400, viewport().width - 32))}
      >
        <h2>{title(props.locale(), app)}</h2>
        <p>{t(props.locale(), "pair_stop_question")}</p>
        <DialogActions>
          <button id="entity-pair-stop" className="mui-outlined" onClick={closeServer}>
            {t(props.locale(), "pair_stop")}
          </button>
          <button id="entity-pair-stay" className="mui-filled" onClick={stayPairing}>
            {t(props.locale(), "pair_continue")}
          </button>
        </DialogActions>
      </Dialog>
      <Snackbar
        id="entity-server-busy"
        open={() => shown() && busy()}
        message={() => t(props.locale(), "backup_working")}
        closeLabel={() => t(props.locale(), "close")}
        autoHideDuration={0}
      />
      <Snackbar
        id="entity-pair-status"
        open={() => shown() && pairNotice() !== ""}
        message={() => (pairNotice() === "" ? "" : t(props.locale(), pairNotice()))}
        closeLabel={() => t(props.locale(), "close")}
        autoHideDuration={0}
      />
      <Snackbar
        id="entity-pair-camera"
        open={() =>
          shown() &&
          screen("pair-scan")() &&
          pairState.value === "" &&
          pairCamera.value === "denied"
        }
        message={() => t(props.locale(), "pair_camera_denied")}
        closeLabel={() => t(props.locale(), "close")}
        action={() =>
          pairCameraReason.value === "blocked"
            ? t(props.locale(), "camera_settings")
            : ""
        }
        onAction={openCameraSettings}
        autoHideDuration={0}
      />
    </div>
  );
}

