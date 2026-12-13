import { parseJson, signal, viewport } from "ziran";
import { timedClipboard } from "ziran/clipboard/timed";
import { Snackbar } from "ziran/mui/snackbar";
import { encode } from "ziran/qr/encode";
import { Dialog } from "ziran/ui/dialog";
import { t } from "../locale";
import { accountUsername } from "./known";
import { accountStatus } from "./state";
import { signedInAccount } from "./temporary";

export function AccountIdentity(props: {
  active: () => boolean;
  locale: () => number;
}) {
  const sharing = signal("");
  const size = signal(1);
  const path = signal("");
  const copying = signal("");
  const notice = signal("");
  const noticeOwner = signal("");
  const copyResult = (reply: unknown) => {
    let state = "";
    if (typeof reply === "string") {
      const parsed = parseJson(reply);
      if (parsed.ok && parsed.value !== null && typeof parsed.value === "object") {
        const result = parsed.value as { state?: string };
        if (typeof result.state === "string") {
          state = result.state;
        }
      }
    }
    if (state === "pending") {
      return;
    }
    if (props.active() && copying.value === signedInAccount.value) {
      notice.value = state === "done" ? "copied" : "copy_failed";
    }
    copying.value = "";
  };
  const copy = () => {
    if (!ready() || copying.value !== "") {
      return;
    }
    notice.value = "";
    copying.value = signedInAccount.value;
    noticeOwner.value = signedInAccount.value;
    copyResult(
      timedClipboard(
        JSON.stringify({
          command: "write",
          value: copying.value,
          seconds: 0
        })
      )
    );
  };
  const frame = () => {
    const previousNotice = notice.value;
    const previousCopy = copying.value;
    if (!props.active() || !ready() || noticeOwner.value !== signedInAccount.value) {
      notice.value = "";
    }
    if (copying.value !== "") {
      copyResult(timedClipboard('{"command":"status"}'));
    }
    return notice.value !== previousNotice || copying.value !== previousCopy;
  };
  const qrPixels = () => {
    // Reserve the dialog header, scan frame, and full-ID control. Even module
    // scales keep the centered square on whole pixels at even viewport sizes.
    const available = Math.max(
      1,
      Math.min(Math.min(400, viewport().width - 32) - 68, viewport().height - 260)
    );
    const scale = Math.max(
      1,
      Math.floor(Math.min(288, available) / (size.value * 2)) * 2
    );
    return size.value * scale;
  };
  const ready = () => accountStatus.value === "ok" && signedInAccount.value !== "";
  const close = () => {
    sharing.value = "";
  };
  const open = () => {
    if (!ready()) {
      return;
    }
    const owner = signedInAccount.value;
    const code = encode(owner, "M");
    if (!code.ok) {
      return;
    }
    let drawing = "";
    for (let y = 0; y < code.size; y++) {
      for (let x = 0; x < code.size; x++) {
        if (code.modules[y * code.size + x] === 0) {
          continue;
        }
        const start = x;
        while (x + 1 < code.size && code.modules[y * code.size + x + 1] !== 0) {
          x++;
        }
        drawing +=
          "M" +
          (start + 4) +
          " " +
          (y + 4) +
          "h" +
          (x - start + 1) +
          "v1H" +
          (start + 4) +
          "z";
      }
    }
    size.value = code.size + 8;
    path.value = drawing;
    sharing.value = owner;
  };
  const shortId = () =>
    signedInAccount.value.slice(0, 8) +
    "…" +
    signedInAccount.value.slice(signedInAccount.value.length - 8);
  const username = () => {
    const value = accountUsername.value;
    let start = 0;
    while (start < value.length && value[start] === "@") {
      start++;
    }
    return "@" + value.slice(start);
  };
  return (
    <section className="entity-account-identity" when={ready()} onFrame={frame}>
      <a
        id="entity-account-username"
        href="#entity-account-share"
        className="entity-account-name"
        when={accountUsername.value !== ""}
        onClick={() => {
          open();
          return true;
        }}
      >
        <span>
          {username()}
          <span className="entity-account-name-focus" aria-hidden="true" />
        </span>
      </a>
      <button
        id="entity-account-owner"
        className="entity-account-id"
        dir="ltr"
        when={accountUsername.value === ""}
        title={t(props.locale(), "copy_id")}
        aria-label={t(props.locale(), "copy_id")}
        onClick={copy}
      >
        {shortId()}
      </button>
      <Dialog
        id="entity-account-share"
        open={() =>
          props.active() &&
          ready() &&
          sharing.value !== "" &&
          sharing.value === signedInAccount.value
        }
        width={() => Math.max(1, Math.min(400, viewport().width - 32))}
        label={() => t(props.locale(), "account")}
        onCancel={close}
        closeLabel={() => t(props.locale(), "close")}
        scrollable={true}
      >
        <h2>{t(props.locale(), "account")}</h2>
        <div className="entity-account-share-body ziran-dialog-body">
          <div
            className="entity-account-qr"
            style={"width:" + (qrPixels() + 26) + "px"}
          >
            <svg
              id="entity-account-qr"
              width={qrPixels()}
              height={qrPixels()}
              shape-rendering="crispEdges"
              viewBox={"0 0 " + size.value + " " + size.value}
              role="img"
              aria-label={sharing.value}
            >
              <rect width={size.value} height={size.value} fill="#ffffff" />
              <path d={path.value} fill="#000000" />
            </svg>
          </div>
          <button
            id="entity-account-share-id"
            className="entity-account-share-id"
            dir="ltr"
            title={t(props.locale(), "copy_id")}
            aria-label={t(props.locale(), "copy_id")}
            onClick={copy}
          >
            <span className="entity-account-share-copy">
              <svg width={16} height={16} viewBox="0 0 24 24" aria-hidden={true}>
                <path
                  d="M8 8H20V20H8ZM4 16V4H16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width={2}
                  stroke-linejoin="round"
                />
              </svg>
              <span>{t(props.locale(), "copy_id")}</span>
            </span>
            <span className="entity-account-share-value">{sharing.value}</span>
          </button>
        </div>
        <Snackbar
          id="entity-account-share-copy-notice"
          open={() =>
            props.active() &&
            ready() &&
            sharing.value === signedInAccount.value &&
            noticeOwner.value === signedInAccount.value &&
            notice.value !== ""
          }
          message={() => t(props.locale(), notice.value)}
          autoHideDuration={3000}
          onClose={() => {
            notice.value = "";
          }}
        />
      </Dialog>
      <Snackbar
        id="entity-account-copy-notice"
        open={() =>
          props.active() &&
          ready() &&
          sharing.value !== signedInAccount.value &&
          noticeOwner.value === signedInAccount.value &&
          notice.value !== ""
        }
        message={() => t(props.locale(), notice.value)}
        autoHideDuration={3000}
        onClose={() => {
          notice.value = "";
        }}
      />
    </section>
  );
}
