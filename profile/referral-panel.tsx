import { signal, type Element } from "ziran";
import { timedClipboard } from "ziran/clipboard/timed";
import { Snackbar } from "ziran/mui/snackbar";
import { documents, type DocumentWrite } from "ziran/storage/documents";
import { accountStatus } from "../account/state";
import { signedInAccount } from "../account/temporary";
import { t } from "../locale";
import { panelText } from "./game-panels-copy";
import { DewFormat, DewNode } from "./game-panels-model";
import {
  invitationCode,
  claimReferral,
  nextReferrals,
  refreshReferrals,
  referralBusy,
  referralError,
  rejectedInvite,
  referralGift,
  referralOrigin,
  referralOwner,
  referralPage,
  referralScope,
  referralSummary
} from "./referrals";

export function referralPanel(props: {
  language: string;
  locale: () => number;
  platform: string;
  app: string;
  invitation: string;
  active: () => boolean;
  profile: () => void;
  resume: () => void;
}): { view: Element; frame: () => boolean } {
  const storage = documents("entity");
  const word = (key: string) => panelText(props.language, "referral_" + key);
  const copy = (value: string) =>
    timedClipboard(JSON.stringify({ command: "write", value, seconds: 0 }));
  const code = signal(""),
    confirmed = signal(""),
    writeFailed = signal(false);
  const allowed = props.platform === "direct" || props.platform === "fdroid";
  let prefill = invitationCode(props.invitation),
    signup = false,
    owner = "",
    generation = -1;
  let loaded = false,
    wasActive = false,
    cleared = false,
    queued: string | undefined;
  let saving: DocumentWrite | undefined;
  const record = () => "referral.pending." + owner + ".txt";
  const load = () => {
    if (loaded || !storage.ready() || accountStatus.value !== "ok") {
      return;
    }
    if (owner === "") {
      loaded = true;
      code.value = prefill;
      prefill = "";
      return;
    }
    const saved = storage.read(record());
    if (!saved.ok) {
      writeFailed.value = true;
      return;
    }
    loaded = true;
    code.value = prefill || (saved.missing ? "" : invitationCode(saved.text));
    if (prefill) {
      queued = prefill;
      prefill = "";
    }
  };
  const frame = () => {
    let changed = false;
    const nextOwner = accountStatus.value === "ok" ? signedInAccount.value : "";
    if (nextOwner !== owner) {
      const afterSignup = signup && owner === "" && nextOwner !== "";
      if (afterSignup) {
        prefill = invitationCode(code.value) || prefill;
      }
      signup = false;
      owner = nextOwner;
      code.value = "";
      confirmed.value = "";
      loaded = false;
      queued = undefined;
      saving = undefined;
      writeFailed.value = false;
      if (afterSignup) {
        props.resume();
      }
      changed = true;
    }
    if (generation !== referralScope.value) {
      generation = referralScope.value;
      wasActive = false;
      cleared = false;
      confirmed.value = "";
    }
    const active = props.active();
    if (!active) {
      wasActive = false;
    } else if (!wasActive && referralOwner.value === owner && owner !== "") {
      refreshReferrals();
      wasActive = true;
    }
    if (active) {
      load();
    }
    if (referralGift.value && referralOwner.value === owner && !cleared) {
      cleared = true;
      code.value = "";
      confirmed.value = "";
      queued = "";
      changed = true;
    }
    if (saving !== undefined && (saving.done() || saving.failed())) {
      writeFailed.value = saving.failed();
      saving = undefined;
      changed = true;
    }
    if (owner !== "" && loaded && saving === undefined && queued !== undefined) {
      saving = storage.write(record(), queued);
      writeFailed.value = saving === undefined;
      queued = undefined;
      changed = true;
    }
    return changed;
  };
  const edit = (value: string) => {
    code.value = value;
    confirmed.value = "";
    queued = invitationCode(value);
  };
  const signIn = () => {
    signup = true;
    props.profile();
  };
  const connected = () => accountStatus.value === "ok" && signedInAccount.value !== "";
  const wrongNode = () =>
    referralOrigin.value !== "" && referralOrigin.value !== DewNode;
  const joined = () => props.active() && connected() && !wrongNode();
  const me = () => referralSummary.value;
  const invalid = () => {
    const input = invitationCode(code.value);
    return input !== "" && (input === me()?.code || input === rejectedInvite.value);
  };
  const bound = () => referralGift.value || (me()?.referrer || "") !== "";
  const eligible = () => allowed && !bound() && me() !== undefined;
  const accept = () => {
    if (confirmed.value !== invitationCode(code.value)) {
      return;
    }
    if (claimReferral(owner, confirmed.value, props.app, allowed)) {
      confirmed.value = "";
    }
  };
  return {
    frame,
    view: (
      <section className="entity-game-card">
        <h2 id="entity-invite-title">{word("code")}</h2>
        {wrongNode() ? (
          <p>{word("issuer")}</p>
        ) : !connected() ? (
          <div>
            <p when={code.value !== ""}>
              {word("pending")} {code.value}
            </p>
            <button
              id="entity-referrals-signin"
              onClick={signIn}
              disabled={accountStatus.value !== "ok"}
            >
              {word("signin")}
            </button>
          </div>
        ) : (
          <div>
            <div className="entity-invite-share" when={me() !== undefined}>
              <p className="entity-invite-code" id="entity-referrals-own-code">
                {me()?.code || ""}
              </p>
              <button
                className="mui-filled"
                onClick={() => {
                  const current = me();
                  if (current !== undefined) {
                    copy(current.code);
                  }
                }}
              >
                {word("copy_code")}
              </button>
              <p when={(me()?.earned || 0) > 0}>
                {word("earned")} {DewFormat(me()?.earned || 0, undefined, "Dew")}
              </p>
              <p when={(me()?.reversed || 0) > 0 || (me()?.offset || 0) > 0}>
                {word("adjustments")} {DewFormat(me()?.reversed || 0, undefined, "Dew")}{" "}
                / {DewFormat(me()?.offset || 0, undefined, "Dew")}
              </p>
            </div>
            <p id="entity-referrals-bound" when={bound() && !referralGift.value}>
              {word("bound")}
            </p>
            <p when={!bound() && !allowed}>{word("store")}</p>
            <div className="entity-invite-form" when={eligible()}>
              <label htmlFor="entity-referrals-invitation">{word("enter")}</label>
              <input
                id="entity-referrals-invitation"
                value={code.value}
                onInput={edit}
                maxlength={512}
              />
              <p role="alert" when={invalid()}>
                {word("cycle")}
              </p>
              <button
                id="entity-referrals-review"
                when={
                  confirmed.value === "" &&
                  !invalid() &&
                  invitationCode(code.value) !== ""
                }
                onClick={() => {
                  confirmed.value = invitationCode(code.value);
                }}
              >
                {word("review")}
              </button>
              <div when={confirmed.value !== ""}>
                <p>{word("confirm")}</p>
                <button
                  id="entity-referrals-accept"
                  onClick={accept}
                  disabled={referralBusy.value}
                >
                  {word("accept")}
                </button>
                <button
                  onClick={() => {
                    confirmed.value = "";
                  }}
                >
                  {t(props.locale(), "cancel")}
                </button>
              </div>
            </div>
            <h3 when={(referralPage.value?.people || []).length > 0}>
              {word("accepted")}
            </h3>
            {(referralPage.value?.people || []).map((person) => (
              <div className="entity-game-row" key={person.owner}>
                <p
                  className="entity-game-name"
                  id={"entity-referrals-accepted-" + person.owner}
                >
                  {person.name}
                </p>
                <time id={"entity-referrals-accepted-date-" + person.owner}>
                  {person.date}
                </time>
              </div>
            ))}
            <button
              when={(referralPage.value?.cursor || "") !== ""}
              disabled={referralBusy.value}
              onClick={nextReferrals}
            >
              {word("next")}
            </button>
          </div>
        )}
        <Snackbar
          id="entity-referrals-gift"
          open={() => joined() && referralGift.value}
          message={() => word("success")}
          closeLabel={() => t(props.locale(), "close")}
        />
        <Snackbar
          id="entity-referrals-error"
          open={() => joined() && referralError.value}
          message={() => word("error")}
          closeLabel={() => t(props.locale(), "close")}
          autoHideDuration={8000}
        />
        <Snackbar
          id="entity-referrals-save-error"
          open={() => joined() && writeFailed.value}
          message={() => t(props.locale(), "save_error")}
          closeLabel={() => t(props.locale(), "close")}
          autoHideDuration={8000}
        />
      </section>
    )
  };
}
