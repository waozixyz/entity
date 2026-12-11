import { signal, type Element } from "ziran";
import { timedClipboard } from "ziran/clipboard/timed";
import { documents, type DocumentWrite } from "ziran/storage/documents";
import { accountOwner, accountStatus } from "../account/state";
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
    if (loaded || !storage.ready() || accountStatus.value !== "ok") return;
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
    const nextOwner = accountStatus.value === "ok" ? accountOwner.value : "";
    if (nextOwner !== owner) {
      const afterSignup = signup && owner === "" && nextOwner !== "";
      if (afterSignup) prefill = invitationCode(code.value) || prefill;
      signup = false;
      owner = nextOwner;
      code.value = "";
      confirmed.value = "";
      loaded = false;
      queued = undefined;
      saving = undefined;
      writeFailed.value = false;
      if (afterSignup) props.resume();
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
    if (active) load();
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
  const connected = () => accountStatus.value === "ok" && accountOwner.value !== "";
  const wrongNode = () =>
    referralOrigin.value !== "" && referralOrigin.value !== DewNode;
  const me = () => referralSummary.value;
  const emptyList = () => {
    const listing = referralPage.value;
    return listing !== undefined && listing.people.length === 0;
  };
  const bound = () => referralGift.value || (me()?.referrer || "") !== "";
  const eligible = () =>
    allowed && !bound() && me() !== undefined;
  const accept = () => {
    if (confirmed.value !== invitationCode(code.value)) return;
    if (claimReferral(owner, confirmed.value, props.app, allowed)) confirmed.value = "";
  };
  return {
    frame,
    view: (
      <section className="entity-game-card">
        <h2>{word("title")}</h2>
        <p>{word("terms")}</p>
        {wrongNode() ? (
          <p role="status">{word("issuer")}</p>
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
            <p id="entity-referrals-gift" role="status" when={referralGift.value}>
              {word("success")}
            </p>
            <p role="alert" when={referralError.value}>
              {word("error")}
            </p>
            <p role="alert" when={writeFailed.value}>
              {t(props.locale(), "save_error")}
            </p>
            <button
              id="entity-referrals-refresh"
              onClick={refreshReferrals}
              disabled={referralBusy.value}
            >
              {panelText(props.language, "elist_refresh")}
            </button>
            <div when={me() !== undefined}>
              <p id="entity-referrals-own-code">{me()?.code || ""}</p>
              <button
                onClick={() => {
                  const current = me();
                  if (current !== undefined) copy(current.code);
                }}
              >
                {word("copy_code")}
              </button>
              <button
                onClick={() => {
                  const current = me();
                  if (current !== undefined)
                    copy(
                      current.link + "?platform=" + props.platform + "&app=" + props.app
                    );
                }}
              >
                {word("share")}
              </button>
              <p>
                {word("earned")} {DewFormat(me()?.earned || 0, undefined, "Dew")}
              </p>
              <p when={(me()?.reversed || 0) > 0 || (me()?.offset || 0) > 0}>
                {word("adjustments")} {DewFormat(me()?.reversed || 0, undefined, "Dew")}{" "}
                / {DewFormat(me()?.offset || 0, undefined, "Dew")}
              </p>
            </div>
            <p id="entity-referrals-bound" when={bound()}>
              {word("bound")}
            </p>
            <p when={!bound() && !allowed}>{word("store")}</p>
            <div when={eligible()}>
              <label htmlFor="entity-referrals-invitation">{word("code")}</label>
              <input
                id="entity-referrals-invitation"
                value={code.value}
                onInput={edit}
                maxlength={512}
              />
              <button
                id="entity-referrals-review"
                when={confirmed.value === "" && invitationCode(code.value) !== ""}
                onClick={() => {
                  confirmed.value = invitationCode(code.value);
                }}
              >
                {word("review")}
              </button>
              <div when={confirmed.value !== ""}>
                <p>{confirmed.value}</p>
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
            <h3>{word("accepted")}</h3>
            <p when={emptyList()}>{word("empty")}</p>
            {(referralPage.value?.people || []).map((person) => (
              <div className="entity-game-row" key={person.owner}>
                <p id={"entity-referrals-accepted-" + person.owner}>{person.name}</p>
                <time id={"entity-referrals-accepted-date-" + person.owner}>{person.date}</time>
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
      </section>
    )
  };
}
