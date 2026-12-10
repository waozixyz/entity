import { signal, viewport } from "ziran";
import { encode } from "ziran/qr/encode";
import { Dialog } from "ziran/ui/dialog";
import { t } from "../locale";
import { accountUsername } from "./known";
import { accountOwner, accountStatus } from "./state";

export function AccountIdentity(props: {
  active: () => boolean;
  locale: () => number;
}) {
  const sharing = signal("");
  const size = signal(1);
  const path = signal("");
  const ready = () => accountStatus.value === "ok" && accountOwner.value !== "";
  const close = () => {
    sharing.value = "";
  };
  const open = () => {
    if (!ready()) {
      return;
    }
    const owner = accountOwner.value;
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
    accountOwner.value.slice(0, 8) +
    "…" +
    accountOwner.value.slice(accountOwner.value.length - 8);
  return (
    <section className="entity-account-identity" when={ready()}>
      <button
        id="entity-account-username"
        className="entity-account-name"
        when={accountUsername.value !== ""}
        onClick={open}
      >
        {accountUsername.value}
      </button>
      <button
        id="entity-account-owner"
        className="entity-account-id"
        when={accountUsername.value === ""}
        onClick={open}
      >
        {shortId()}
      </button>
      <Dialog
        id="entity-account-share"
        open={() =>
          props.active() &&
          ready() &&
          sharing.value !== "" &&
          sharing.value === accountOwner.value
        }
        width={() => Math.max(1, Math.min(400, viewport().width - 32))}
        label={() => t(props.locale(), "account")}
        onCancel={close}
      >
        <h2>{t(props.locale(), "account")}</h2>
        <div className="entity-account-qr">
          <svg
            id="entity-account-qr"
            width={240}
            height={240}
            viewBox={"0 0 " + size.value + " " + size.value}
            role="img"
            aria-label={sharing.value}
          >
            <rect width={size.value} height={size.value} fill="#ffffff" />
            <path d={path.value} fill="#000000" />
          </svg>
        </div>
        <p className="entity-account-share-id">{sharing.value}</p>
        <div className="ziran-dialog-actions">
          <button id="entity-account-share-close" onClick={close}>
            {t(props.locale(), "close")}
          </button>
        </div>
      </Dialog>
    </section>
  );
}
