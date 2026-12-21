import { parseJson, randomId, signal, type Element } from "ziran";
import { Snackbar } from "ziran/mui/snackbar";
import { documents } from "ziran/storage/documents";
import { sha256 } from "ziran/crypto/sha256";
import { signedInAccount } from "../account/temporary";
import { t } from "../locale";
import { profile } from "./state";
import { providerRequest } from "./game-services";
import { panelText } from "./game-panels-copy";
import { DewNode, fields, text } from "./game-panels-model";
import { parseWaltCapabilities, waltAmount } from "./walt-funding-model";
import type { WaltCapabilities } from "./walt-funding-model";
import { walletPurchase } from "./walt-funding-controller";
import type { WalletPurchase, WalletReply } from "./walt-funding-controller";
import { walletText } from "./walt-funding-copy";

function decode(raw: string): unknown {
  const parsed = parseJson(raw);
  return parsed.ok ? parsed.value : undefined;
}

function reply(raw: string): WalletReply {
  const value = fields(decode(raw));
  return {
    status: text(value.status),
    code: typeof value.code === "number" ? value.code : 0,
    owner: text(value.owner),
    origin: text(value.origin),
    body: value.body
  };
}

export function WalletFunding(props: {
  active: () => boolean;
  edition: string;
  enabled: boolean;
  app: string;
  language: () => string;
  locale: () => number;
  onCredited: () => void;
}): Element {
  const allowed = () => props.enabled && props.edition === "direct";
  const storage = documents("entity");
  const revision = signal(0);
  const selected = signal("");
  let owner = "";
  let origin = "";
  let purchase: WalletPurchase | undefined;
  let capabilities: WaltCapabilities | undefined;
  let capabilitiesPending = false;
  let capabilitiesAt = 0;
  let linkPending = false;
  let linkURL = "";
  let credited = "";
  let view = "";
  const current = () =>
    allowed() &&
    owner !== "" &&
    owner === signedInAccount.value &&
    origin === profile.value.nodes[profile.value.preferred] &&
    origin === DewNode;
  const request = (
    key: string,
    method: string,
    path: string,
    body: string,
    refresh: boolean
  ) => reply(providerRequest(key, method, path, body, refresh));
  const word = (key: string) => walletText(props.language(), key);
  const common = (key: string) => panelText(props.language(), key);
  const capabilitiesPath =
    "/api/v1/tokens/purchases/walt/capabilities?app_id=" + props.app;
  const pump = () => {
    if (!allowed() || !props.active()) {
      return;
    }
    const account = signedInAccount.value;
    const node = profile.value.nodes[profile.value.preferred];
    if (account !== owner || node !== origin) {
      owner = account;
      origin = node;
      capabilities = undefined;
      capabilitiesPending = false;
      capabilitiesAt = 0;
      linkPending = false;
      linkURL = "";
      credited = "";
      selected.value = "";
      purchase = undefined;
      if (current()) {
        purchase = walletPurchase({
          owner,
          origin,
          app: props.app,
          filename:
            "wallet-payment." +
            owner +
            "." +
            sha256(origin) +
            "." +
            props.app +
            ".json",
          storage,
          decode,
          current,
          random: randomId,
          request: (method, path, body, refresh) =>
            request("wallet-order", method, path, body, refresh)
        });
      }
    }
    if (!current()) {
      return;
    }
    const now = Date.now();
    if (!capabilitiesPending && now >= capabilitiesAt) {
      request("wallet-options", "GET", capabilitiesPath, "", true);
      capabilitiesPending = true;
    }
    if (capabilitiesPending) {
      const response = request("wallet-options", "GET", capabilitiesPath, "", false);
      if (response.status !== "pending" && response.status !== "idle") {
        capabilitiesPending = false;
        capabilitiesAt = now + 15000;
        capabilities =
          response.status === "done" &&
          response.code === 200 &&
          response.owner === owner &&
          response.origin === origin
            ? parseWaltCapabilities(response.body)
            : undefined;
      }
    }
    if (linkPending) {
      const response = request(
        "wallet-link",
        "POST",
        "/api/v1/lumi/telegram/link",
        "{}",
        false
      );
      if (response.status !== "pending" && response.status !== "idle") {
        linkPending = false;
        const url = text(fields(response.body).url);
        const prefix = "https://t.me/inlumi_bot?start=";
        const token = url.slice(prefix.length);
        let valid = url.startsWith(prefix) && token.length === 32;
        for (let index = 0; index < token.length; index++) {
          if ("0123456789abcdef".indexOf(token[index]) < 0) {
            valid = false;
          }
        }
        linkURL =
          response.status === "done" &&
          response.code === 200 &&
          response.owner === owner &&
          response.origin === origin &&
          valid
            ? url
            : "";
      }
    }
    purchase?.pump(now);
    const order = purchase?.attempt()?.order;
    if (
      purchase?.state() === "tracking" &&
      order?.status === "credited" &&
      order.receipt_id !== credited
    ) {
      credited = order.receipt_id;
      props.onCredited();
    }
    const next = JSON.stringify({
      capabilities,
      phase: purchase?.state(),
      attempt: purchase?.attempt(),
      linkURL,
      linkPending
    });
    if (view !== next) {
      view = next;
      revision.value++;
    }
  };
  const render = (): Element => {
    const pending = purchase?.attempt();
    const phase = purchase?.state() ?? "loading";
    if (
      !current() ||
      (capabilities?.available !== true &&
        capabilities?.reason !== "telegram_link_required" &&
        pending === undefined)
    ) {
      return <div />;
    }
    const order = phase === "tracking" ? pending?.order : undefined;
    const busy =
      phase === "saving" ||
      phase === "checking" ||
      phase === "create" ||
      phase === "loading" ||
      phase === "storage-error";
    const offer =
      capabilities?.products.find((item) => item.product_id === selected.value) ??
      capabilities?.products[0];
    // Polling alternates between phases, so follow the order instead of them.
    const notice =
      phase === "storage-error"
        ? word("saved")
        : pending === undefined
          ? ""
          : phase === "quote-changed"
            ? word("changed")
            : phase === "retry"
              ? common("profile_dew_node_error")
              : order?.status === "credited"
                ? common("profile_dew_play_credited")
                : order?.status === "expired" || order?.status === "cancelled"
                  ? word(order.status)
                  : word(pending.order === undefined ? "checking" : "waiting");
    return (
      <section className="entity-game-card">
        <h2>Walt Pay</h2>
        <Snackbar
          id="entity-walt-status"
          open={() => notice !== ""}
          message={() => notice}
          closeLabel={() => t(props.locale(), "close")}
          autoHideDuration={0}
        />
        {capabilities?.reason === "telegram_link_required" && pending === undefined ? (
          <div>
            <p>{word("link")}</p>
            {linkURL !== "" ? (
              <a href={linkURL}>{word("open")}</a>
            ) : (
              <button
                disabled={linkPending}
                onClick={() => {
                  if (current()) {
                    request(
                      "wallet-link",
                      "POST",
                      "/api/v1/lumi/telegram/link",
                      "{}",
                      true
                    );
                    linkPending = true;
                  }
                }}
              >
                {word("open")}
              </button>
            )}
            <button
              onClick={() => {
                capabilitiesAt = 0;
              }}
            >
              {common("elist_refresh")}
            </button>
          </div>
        ) : pending === undefined ? (
          <div>
            <h3>{word("review")}</h3>
            <div className="entity-game-packs">
              {capabilities?.products.map((item) => (
                <button
                  key={item.product_id}
                  aria-pressed={offer?.product_id === item.product_id}
                  disabled={busy}
                  onClick={() => {
                    selected.value = item.product_id;
                  }}
                >
                  {waltAmount(item.token_units, 6)} Dew ·{" "}
                  {waltAmount(item.amount_atoms, 8)} BTC
                </button>
              ))}
            </div>
            <p>{word("fees")}</p>
            <button
              className="mui-filled"
              disabled={busy || offer === undefined || capabilities?.available !== true}
              onClick={() => {
                if (
                  current() &&
                  capabilities?.available === true &&
                  offer !== undefined
                ) {
                  purchase?.begin(offer);
                }
              }}
            >
              {common("profile_dew_confirm_purchase")}
            </button>
          </div>
        ) : (
          <div>
            <p>
              {waltAmount(pending.offer.token_units, 6)} Dew ·{" "}
              {waltAmount(pending.offer.amount_atoms, 8)} BTC
            </p>
            {phase === "quote-changed" ? (
              <button
                onClick={() => {
                  purchase?.finish();
                  capabilitiesAt = 0;
                }}
              >
                {word("review")}
              </button>
            ) : order?.status === "credited" ? (
              <p>
                {word("receipt")}: {order.receipt_id}
              </p>
            ) : undefined}
            {order !== undefined && (
              <p>
                {word("order")}: {order.id}
              </p>
            )}
            {order?.status === "awaiting_payer" &&
              order.bot_url !== "" &&
              order.expires_at * 1000 > Date.now() &&
              capabilities?.available === true && (
                <a href={order.bot_url}>{word("open")}</a>
              )}
            <button
              disabled={busy || phase === "storage-error" || phase === "quote-changed"}
              onClick={() => {
                purchase?.check();
              }}
            >
              {common("elist_refresh")}
            </button>
            {order !== undefined &&
              (order.status === "credited" ||
                order.status === "expired" ||
                order.status === "cancelled") && (
                <button
                  onClick={() => {
                    purchase?.finish();
                  }}
                >
                  {word("done")}
                </button>
              )}
          </div>
        )}
      </section>
    );
  };
  return (
    <div onFrame={pump}>
      {revision.value >= 0 && props.active() && allowed() && render()}
    </div>
  );
}
