import { parseJson, randomId, signal, type Element } from "ziran";
import { service } from "ziran/host/host";
import { documents } from "ziran/storage/documents";
import { timedClipboard } from "ziran/clipboard/timed";
import { encode } from "ziran/qr/encode";
import { sha256 } from "ziran/crypto/sha256";
import { Snackbar } from "ziran/mui/snackbar";
import { Tabs, TabPanel } from "ziran/mui/tabs";
import { accountLocal, dewAccount, signedInAccount } from "../account/temporary";
import {
  accountStatus,
  accountWriting,
  carryGuestDew,
  explainGuestDew,
  openGuestDew,
  guestDewAllowed
} from "../account/state";
import { openDewSignUp, openSignIn } from "../account/server";
import { AccountNotices } from "../account/section";
import { ServerDialog } from "../account/server-view";
import { accountUsername } from "../account/known";
import { profile, profileWriting } from "./state";
import { publicIcon, defaultPicture, withSetPicture } from "../pictures/choice";
import { pictureFromHost } from "../pictures/host";
import { ProfilePicture } from "../pictures/image";
import { t } from "../locale";
import { leaderboard, panelRequest } from "./game-services";
import { panelText } from "./game-panels-copy";
import { panelReply, planPurchase } from "./game-plan-purchase";
import type { PlanPurchase } from "./game-plan-purchase";
import {
  DewNode,
  DewFormat,
  storageUsageText,
  Piconero,
  Satoshi,
  PackSizes,
  amount,
  fields,
  text,
  parseAccount,
  parseFunding,
  parseBitcoinFunding,
  bitcoinIntent,
  parseDeposits,
  topupIntent,
  typedDew,
  rankingRows,
  playOffers,
  playSavings,
  playPackSize,
  playVerification,
  playVerified
} from "./game-panels-model";
import type { RankRow, DewAccount, Funding, Deposit } from "./game-panels-model";
import { ProfileAction } from "./action";
import { referralPanel } from "./referral-panel";
import { WalletFunding } from "./wallet-funding-disabled";
import "./game-panels.css";

const billing = service("play-billing");

function object(raw: unknown): unknown {
  if (typeof raw !== "string") {
    return undefined;
  }
  const parsed = parseJson(raw);
  return parsed.ok ? parsed.value : undefined;
}

export function GameIcon(props: { path: string }) {
  return (
    <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
      <path
        d={props.path}
        fill="none"
        stroke="currentColor"
        stroke-width={2}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

function DewGem(props: { compact?: boolean }) {
  return (
    <div className={props.compact ? "entity-dew-small" : "entity-dew-gem"}>
      <svg width={props.compact ? 38 : 84} height={props.compact ? 41 : 90} viewBox="0 0 84 90" aria-hidden={true}>
        <path d="M42 2L69 38L76 59L66 77L43 87L19 78L8 59L14 39Z" fill="#112970" />
        <path d="M42 7L66 39L72 58L62 74L43 82L21 74L12 58L18 40Z" fill="#087be7" />
        <path d="M42 7L34 38L12 58L18 40Z" fill="#8af6ff" />
        <path d="M42 7L66 39L34 38Z" fill="#25cafb" />
        <path d="M34 38L66 39L49 65L20 62Z" fill="#00a6ff" />
        <path d="M66 39L72 58L62 74L43 82L49 65Z" fill="#1342b6" />
        <path d="M12 58L49 65L43 82L21 74Z" fill="#005dc9" />
        <path d="M25 33L28 44L39 47L28 50L25 61L22 50L11 47L22 44Z" fill="#ffffff" />
      </svg>
    </div>
  );
}

/** How long the page waits for Google Play's prices, in milliseconds. */
const playLoading = 8000;

export function GamePanels(props: {
  registerBack: (back: () => boolean) => void;
  section: string;
  edition: string;
  waltPay?: boolean;
  purchaseApp?: string;
  app: string;
  // True when the host app uploads data counted against the storage allowance.
  storage: boolean;
  invitation: string;
  language: string | (() => string);
  locale: () => number;
  panelHeader?: Element;
  appName?: string;
  social?: boolean;
  profileScreen: (active: () => boolean, actions: Element) => Element;
}) {
  // Opened to buy Dew: Back leaves for the page that sent the person here.
  const purchaseEntry = props.section === "buy-dew";
  const section = signal(
    purchaseEntry ? "dew" : props.section === "dew" ||
      props.section === "leaderboard" ||
      props.section === "referrals"
      ? props.section
      : "profile"
  );
  let directDew =
    purchaseEntry || (props.app === "shovey" && section.value === "dew");
  const initialDewPage = () => directDew && purchaseEntry ? "buy" : "overview";
  const dewPage = signal(initialDewPage());
  const paymentMethod = signal("monero");
  const shovey = props.app === "shovey";
  const showCode = signal(false);
  // Google Play sells fixed packs, so they stand right below the balance.
  const gplay = props.edition === "gplay";
  const buying = () =>
    section.value === "dew" &&
    (dewPage.value === "buy" || (gplay && dewPage.value === "overview"));
  const revision = signal(0),
    selected = signal("500"),
    confirming = signal("");
  const storage = documents("entity");
  let owner = "",
    origin = "",
    ranksReady = false,
    lastPoll = 0,
    fundingRefreshAt = 0,
    addressRefreshAt = 0,
    refreshed = false;
  let account: DewAccount | undefined,
    funding: Funding | undefined,
    deposits: Deposit[] | undefined;
  let ranks: RankRow[] | undefined,
    rankError = false,
    dewError = false,
    addressError = false;
  fundingRefreshAt = 0;
  let purchase: PlanPurchase | undefined;
  let playState: unknown,
    playStatus = "",
    playToken = "",
    playAt = 0,
    playRetryAt = 0,
    // When the packs were first missing, and whether Play has none to sell.
    playEmptyAt = 0,
    playClosed = false;
  let qrPath = "",
    qrSize = 1,
    qrValue = "",
    copied = false,
    copyPending = false;
  let purchaseState = "";
  const language = () =>
    typeof props.language === "function" ? props.language() : props.language;
  const word = (key: string, first = "", second = "") =>
    panelText(language(), key, first, second);
  // The guest of a fresh start is made within a few frames.
  const awaitingGuest = () =>
    guestDewAllowed() && dewAccount.value === "" && !accountLocal.value;
  const connected = () =>
    section.value === "dew"
      ? dewAccount.value !== "" || awaitingGuest()
      : signedInAccount.value !== "";
  const busyAccount = () =>
    accountStatus.value !== "ok" || accountWriting.value || profileWriting.value;
  const currentOrigin = () => profile.value.nodes[profile.value.preferred];
  const direct = () => props.edition === "direct" || props.edition === "fdroid";
  const current = () =>
    owner !== "" && owner === dewAccount.value && origin === currentOrigin();
  const reset = () => {
    owner = dewAccount.value;
    origin = currentOrigin();
    account = undefined;
    funding = undefined;
    deposits = undefined;
    addressRefreshAt = 0;
    ranks = undefined;
    rankError = false;
    dewError = false;
    addressError = false;
    refreshed = false;
    ranksReady = false;
    dewPage.value = initialDewPage();
    showCode.value = false;
    paymentMethod.value = "monero";
    selected.value = "500";
    confirming.value = "";
    copied = false;
    copyPending = false;
    qrValue = "";
    purchaseState = "";
    playState = undefined;
    playStatus = "";
    playToken = "";
    playAt = 0;
    playRetryAt = 0;
    playEmptyAt = 0;
    playClosed = false;
    purchase =
      owner !== ""
        ? planPurchase(storage, owner, origin, randomId, panelRequest)
        : undefined;
  };
  const refresh = () => {
    if (!current()) {
      return;
    }
    if (section.value === "dew" && origin === DewNode) {
      panelRequest("dew-account", "", true);
      if (buying() && direct()) {
        // The address and rate rarely change and nodes limit how often they are
        // asked for, so only the receipts follow every refresh.
        if (Date.now() >= addressRefreshAt) {
          panelRequest(
            paymentMethod.value === "bitcoin" ? "dew-bitcoin-address" : "dew-address",
            "",
            true
          );
          addressRefreshAt = Date.now() + 300000;
        }
        panelRequest(
          paymentMethod.value === "bitcoin" ? "dew-bitcoin-deposits" : "dew-deposits",
          "",
          true
        );
        fundingRefreshAt = Date.now() + 15000;
      }
    } else if (section.value === "leaderboard") {
      panelRequest("friends", "", true);
      panelRequest("shovey-ranks", "", true);
    }
    refreshed = true;
  };
  const choose = (next: string) => {
    directDew = false;
    section.value = next;
    ranksReady = false;
    dewPage.value = "overview";
    refreshed = false;
    confirming.value = "";
  };
  const walletFunding = (
    <WalletFunding
      active={() => buying() && current()}
      edition={props.edition}
      enabled={props.waltPay === true}
      app={props.purchaseApp ?? props.app}
      language={language}
      locale={props.locale}
      onCredited={() => {
        refreshed = false;
      }}
    />
  );
  const openDew = (page: string) => {
    showCode.value = false;
    dewPage.value = page;
    confirming.value = "";
    if (page === "buy") {
      refreshed = false;
    }
  };
  props.registerBack(() => {
    if (section.value === "profile") {
      return false;
    }
    if (section.value === "dew" && dewPage.value === "plans") {
      openDew(initialDewPage());
    } else if (directDew && purchaseEntry) {
      return false;
    } else if (section.value === "dew" && dewPage.value !== "overview") {
      openDew("overview");
    } else if (directDew) {
      return false;
    } else {
      choose("profile");
    }
    return true;
  });
  const updateQr = (value: string) => {
    if (value === qrValue) {
      return;
    }
    qrValue = value;
    qrPath = "";
    qrSize = 1;
    const result = encode(value, "M");
    if (!result.ok) {
      return;
    }
    qrSize = result.size;
    for (let y = 0; y < result.size; y++) {
      for (let x = 0; x < result.size; x++) {
        if (result.modules[y * result.size + x]) {
          qrPath += "M" + x + " " + y + "h1v1h-1z";
        }
      }
    }
  };
  const play = (now: number) => {
    if (props.edition !== "gplay" || !current() || origin !== DewNode) {
      return;
    }
    if (now >= playAt) {
      playAt = now + 1000;
      playState = object(billing("products:dew_10,dew_100,dew_500,dew_1000,dew_5000"));
    }
    const state = fields(playState);
    if (playOffers(playState).length > 0) {
      playEmptyAt = 0;
      playClosed = false;
      if (state.error) {
        playStatus = "unavailable";
      }
    } else {
      // Play answers without packs where it does not sell this app.
      playEmptyAt = playEmptyAt || now;
      playClosed =
        playState === undefined || Boolean(state.error) || now - playEmptyAt >= playLoading;
    }
    // Tokens stay with Play across restarts until the signed-in account's node
    // confirms credit. A different account's purchase is left untouched.
    const all = Array.isArray(state.purchases) ? state.purchases : [];
    for (let i = 0; i < all.length; i++) {
      const row = fields(all[i]);
      if (row.account !== sha256(owner) || row.pending === true) {
        continue;
      }
      const verification = playVerification({
        package: state.package,
        purchases: [row]
      });
      if (verification === undefined || now < playRetryAt) {
        continue;
      }
      const token = verification.purchase_token,
        fresh = token !== playToken;
      playToken = token;
      const result = panelReply(
        panelRequest("dew-play-verify", JSON.stringify(verification), fresh)
      );
      playStatus = "verifying";
      if (result.status === "pending" || result.status === "idle") {
        return;
      }
      if (
        result.owner === owner &&
        playVerified(
          result.status === "done" && result.code === 200,
          result.code,
          result.raw
        )
      ) {
        playState = object(billing("done:" + token));
        playToken = "";
        playStatus = "credited";
        panelRequest("dew-account", "", true);
      } else {
        playStatus = "failed";
        playRetryAt = now + 10000;
        playToken = "";
      }
      return;
    }
  };
  const referrals = referralPanel({
    language: language(),
    locale: props.locale,
    app: props.app,
    platform: props.edition === "gplay" ? "play" : props.edition,
    invitation: props.invitation,
    active: () => section.value === "referrals",
    profile: () => choose("profile"),
    resume: () => choose("referrals")
  });
  const frame = () => {
    let changed = referrals.frame();
    const previousPurchase = purchaseState,
      previousPlay = playStatus,
      previousProducts = playState,
      previousClosed = playClosed;
    const now = Date.now();
    if (section.value === "dew" && dewAccount.value !== signedInAccount.value) {
      openGuestDew();
    }
    if (owner !== dewAccount.value || origin !== currentOrigin()) {
      reset();
      changed = true;
    }
    if (buying() && direct() && now >= fundingRefreshAt) {
      refreshed = false;
    }
    if (purchase !== undefined && current()) {
      purchase.pump();
      const nextPurchase = purchase.state();
      if (purchaseState === "clearing" && nextPurchase === "idle") {
        panelRequest("dew-account", "", true);
      }
      purchaseState = nextPurchase;
    }
    if (copyPending && current()) {
      const reply = fields(object(timedClipboard('{"command":"status"}')));
      copyPending = reply.state === "pending";
      copied = reply.state === "done";
      changed = !copyPending || changed;
    }
    if (
      (section.value === "dew" || (section.value === "leaderboard" && !ranksReady)) &&
      connected() &&
      current() &&
      (!refreshed || now - lastPoll >= 250)
    ) {
      lastPoll = now;
      if (!refreshed) {
        refresh();
      }
      if (section.value === "dew" && origin === DewNode) {
        const response = panelReply(panelRequest("dew-account", "", false));
        const parsed =
          response.owner === owner && response.status === "done"
            ? parseAccount(response.body, owner)
            : undefined;
        const failed =
          response.status === "failed" ||
          (response.status === "done" && parsed === undefined);
        changed =
          changed ||
          failed !== dewError ||
          (parsed !== undefined && JSON.stringify(account) !== JSON.stringify(parsed));
        if (parsed !== undefined) {
          account = parsed;
        }
        dewError = failed;
        if (buying() && direct()) {
          const bitcoin = paymentMethod.value === "bitcoin";
          const address = panelReply(
            panelRequest(bitcoin ? "dew-bitcoin-address" : "dew-address", "", false)
          );
          const value =
            address.owner === owner && address.status === "done"
              ? (bitcoin ? parseBitcoinFunding : parseFunding)(address.body, owner)
              : undefined;
          const previousError = addressError;
          if (value !== undefined) {
            changed = changed || JSON.stringify(funding) !== JSON.stringify(value);
            funding = value;
          }
          // A Monero address and its rate stay valid when a renewal fails. An
          // answer that is wrong, or a Bitcoin rate that cannot be renewed, ends
          // the offer.
          if (
            (address.status === "failed" && bitcoin) ||
            (address.status === "done" && value === undefined)
          ) {
            funding = undefined;
            deposits = undefined;
          }
          addressError =
            funding === undefined &&
            (address.status === "failed" || address.status === "done");
          const receipt = panelReply(
            panelRequest(bitcoin ? "dew-bitcoin-deposits" : "dew-deposits", "", false)
          );
          if (receipt.status === "done" && receipt.owner === owner) {
            const next = parseDeposits(receipt.body);
            changed = changed || JSON.stringify(deposits) !== JSON.stringify(next);
            deposits = next;
          }
          changed = changed || previousError !== addressError;
        }
      } else if (section.value === "leaderboard") {
        const people = panelReply(panelRequest("friends", "", false)),
          scores = panelReply(panelRequest("shovey-ranks", "", false));
        const own = fields(object(leaderboard("status")));
        if (
          people.status === "done" &&
          scores.status === "done" &&
          people.owner === owner &&
          scores.owner === owner
        ) {
          ranksReady = true;
          ranks = rankingRows(
            people.body,
            scores.body,
            owner,
            accountUsername.value,
            amount(own.solved),
            publicIcon(profile.value),
            typeof own.skin === "number" ? own.skin : -1
          );
        }
        const previousError = rankError;
        rankError =
          people.status === "failed" ||
          scores.status === "failed" ||
          (people.status === "done" && scores.status === "done" && ranks === undefined);
        ranksReady = ranksReady || rankError;
        changed = changed || ranksReady || previousError !== rankError;
      }
    }
    play(now);
    if (
      changed ||
      previousPurchase !== purchaseState ||
      previousPlay !== playStatus ||
      previousClosed !== playClosed ||
      (buying() && previousProducts !== playState)
    ) {
      revision.value++;
      return true;
    }
    return false;
  };
  const buy = (product: string) => {
    if (!gplay || !current() || playPackSize(product) === 0) {
      return;
    }
    if (!carryGuestDew(owner)) {
      playStatus = "unavailable";
      revision.value++;
      return;
    }
    playState = object(billing("buy:" + product + "|" + owner));
    playStatus = "";
    revision.value++;
  };
  const copyAddress = () => {
    if (funding === undefined || !current()) {
      return;
    }
    const answer = fields(
      object(
        timedClipboard(
          JSON.stringify({
            command: "write",
            value: funding.address,
            seconds: 0
          })
        )
      )
    );
    copied = answer.state === "done";
    copyPending = answer.state === "pending";
    revision.value++;
  };
  const depositStatus = (status: string) => {
    if (status === "credited" || status === "finalized") {
      return word("dew_deposit_credited");
    }
    if (status === "reversed" || status === "compensated") {
      return word("dew_deposit_reversed");
    }
    if (
      status === "below_minimum" ||
      status === "awaiting_rate" ||
      status === "missing"
    ) {
      return word("dew_deposit_" + status);
    }
    if (
      status === "reorg_hold" ||
      status === "rollback_hold" ||
      status === "compensation_hold" ||
      status === "conflict_hold"
    ) {
      return word("dew_deposit_held");
    }
    return word("dew_deposit_pending");
  };
  const showRanks = () => {
    revision.value;
    return (
      <section className="entity-game-card">
        <h2>{word("profile_leaderboard_title")}</h2>
        <Snackbar
          id="entity-ranks-error"
          open={() => rankError}
          message={() => word("leaderboard_refresh_failed")}
          closeLabel={() => t(props.locale(), "close")}
          autoHideDuration={8000}
        />
        <div className="entity-game-row entity-game-heading">
          <span className="entity-game-place">#</span>
          <span className="entity-game-name">{word("profile_friends_title")}</span>
          <span>{word("leaderboard_levels")}</span>
        </div>
        {(ranks === undefined ? [] : ranks).map((row, index) => (
          <div
            key={row.id}
            className={row.own ? "entity-game-row entity-game-own" : "entity-game-row"}
          >
            <span className="entity-game-place">{index + 1}</span>
            <ProfilePicture
              choice={() =>
                props.app === "shovey" && row.gameIcon >= 1 && row.gameIcon <= 8
                  ? withSetPicture(defaultPicture(), row.gameIcon - 1)
                  : pictureFromHost(String(row.icon))
              }
              size={32}
              label={() =>
                row.own && !accountUsername.value ? word("leaderboard_you") : row.name
              }
              avatar={true}
            />
            <span className="entity-game-name" id={"entity-rank-name-" + row.id}>
              {row.own && !accountUsername.value ? word("leaderboard_you") : row.name}
            </span>
            <strong>{row.value}</strong>
          </div>
        ))}
      </section>
    );
  };
  // Only an account uploads data that needs storage.
  const stored = () => props.storage && signedInAccount.value !== "";
  explainGuestDew(() => word("profile_dew_guest_sign_in"));
  const accountDialog = (
    <div>
      <ServerDialog locale={props.locale} appName={props.appName} />
      <AccountNotices locale={props.locale} />
    </div>
  );
  // The person stays on the Dew page, which shows the account once it is there.
  const accountButtons = () => (
    <div className="entity-dew-account">
      <button
        id="entity-dew-create-account"
        className="mui-filled"
        disabled={busyAccount()}
        onClick={openDewSignUp}
      >
        {t(props.locale(), "account_create")}
      </button>
      <button id="entity-dew-sign-in" disabled={busyAccount()} onClick={openSignIn}>
        {t(props.locale(), "sign_in")}
      </button>
    </div>
  );
  const showDew = () => {
    revision.value;
    const plan = account,
      address = funding;
    const intent =
      buying() && direct() && paymentMethod.value !== "bitcoin" && address !== undefined
        ? topupIntent(address, typedDew(selected.value), language(), true)
        : undefined;
    const bitcoin =
      buying() && direct() && paymentMethod.value === "bitcoin" && address !== undefined
        ? bitcoinIntent(address, typedDew(selected.value))
        : undefined;
    const divisor = paymentMethod.value === "bitcoin" ? Satoshi : Piconero;
    const ticker = paymentMethod.value === "bitcoin" ? "BTC" : "XMR";
    const atomic = bitcoin !== undefined ? bitcoin.atomic : (intent?.atomic ?? -1);
    const uri = bitcoin !== undefined ? bitcoin.uri : (intent?.monero ?? "");
    const payable = address !== undefined && atomic >= address.minimumAtomic;
    // One atomic unit is the smallest payment there is, so it needs no mention.
    const minimum = address !== undefined && address.minimumAtomic > 1 && (
      <p>
        {word("profile_dew_minimum")} · {DewFormat(address.minimumAtomic, divisor)}{" "}
        {ticker}
      </p>
    );
    // Drawn together with the amount and address it carries, never a step later.
    const expanded = !shovey || showCode.value;
    if (expanded && paymentMethod.value !== "other" && payable) {
      updateQr(uri);
    }
    const state = fields(playState),
      products = buying() && props.edition === "gplay" ? playOffers(playState) : [];
    const pending = purchase !== undefined && purchase.current() !== undefined;
    const busy = purchase !== undefined && purchase.busy();
    return (
      <section className="entity-game-dew">
        {(dewPage.value === "overview" || (gplay && buying())) && (
          <div className="entity-game-card">
            {props.app === "shovey" && <DewGem />}
            <h2>{word("profile_dew_title")}</h2>
            <strong className="entity-game-balance">
              {plan === undefined ? "—" : DewFormat(plan.balance.units)} Dew
            </strong>
            <Snackbar
              id="entity-dew-error"
              open={() => dewError}
              message={() => word("profile_dew_error")}
              closeLabel={() => t(props.locale(), "close")}
              autoHideDuration={8000}
            />
            {stored() && plan !== undefined && (
              <p>
                {plan.planSize === "" ? word("profile_dew_plan_free") : plan.planSize} ·{" "}
                {storageUsageText(plan.usedBytes, plan.limitBytes)}
              </p>
            )}
            {stored() &&
              plan !== undefined &&
              plan.usedBytes >= plan.limitBytes && <p>{word("profile_dew_full")}</p>}
            {!gplay && (
              <button
                id="entity-buy-dew"
                className="mui-filled"
                onClick={() => openDew("buy")}
              >
                {word("profile_dew_buy")}
              </button>
            )}
            {stored() && (
              <button
                id="entity-dew-plans"
                disabled={plan === undefined}
                onClick={() => openDew("plans")}
              >
                {word("profile_dew_plans")}
              </button>
            )}
          </div>
        )}
        {buying() && (
          <div className="entity-game-card">
            {shovey ? (
              <div className="entity-dew-heading">
                <DewGem compact={true} />
                <h2>{word("profile_dew_buy")}</h2>
              </div>
            ) : (
              <h2>{word("profile_dew_buy")}</h2>
            )}
            {gplay ? (
              <div>
                <div className="entity-game-packs">
                  {products.map((product) => {
                    const id = product.id,
                      savings = playSavings(playState, id);
                    return (
                      <button
                        key={id}
                        disabled={
                          !current() ||
                          state.ready !== true ||
                          playStatus === "verifying"
                        }
                        onClick={() => buy(id)}
                      >
                        <strong>{playPackSize(id)} Dew</strong>
                        <span>{product.price}</span>
                        {savings > 0 && <span>{savings}%</span>}
                      </button>
                    );
                  })}
                </div>
                <p>
                  {word(
                    products.length > 0
                      ? "profile_dew_play_comparison"
                      : playClosed
                        ? "profile_dew_play_unavailable"
                        : "profile_dew_play_loading"
                  )}
                </p>
                <Snackbar
                  id="entity-dew-play-status"
                  open={() => playStatus !== ""}
                  message={() => word("profile_dew_play_" + playStatus)}
                  closeLabel={() => t(props.locale(), "close")}
                  autoHideDuration={playStatus === "credited" ? 4000 : 0}
                />
              </div>
            ) : direct() ? (
              <div>
                <div className="entity-game-packs">
                  {PackSizes.map((size) => (
                    <button
                      key={String(size)}
                      className={
                        selected.value === String(size) ? "entity-game-selected" : ""
                      }
                      onClick={() => {
                        selected.value = String(size);
                      }}
                    >
                      {size} Dew
                    </button>
                  ))}
                </div>
                <div className="entity-dew-custom">
                  <label htmlFor="entity-dew-amount">
                    {shovey ? word("dew_custom_amount") : "Dew"}
                  </label>
                  <input
                    id="entity-dew-amount"
                    inputMode="numeric"
                    value={selected.value}
                    onInput={(value) => {
                      selected.value = value;
                    }}
                  />
                  {shovey && <strong>Dew</strong>}
                </div>
                <Tabs
                  id="entity-dew-method"
                  label={() => word("dew_payment_method")}
                  items={() => [
                    { id: "monero", label: "Monero" },
                    { id: "bitcoin", label: "Bitcoin" },
                    { id: "other", label: word("dew_other_coins") }
                  ]}
                  value={() => paymentMethod.value}
                  onChange={(value) => {
                    if (value === paymentMethod.value) {
                      return;
                    }
                    funding = undefined;
                    deposits = undefined;
                    addressRefreshAt = 0;
                    addressError = false;
                    refreshed = false;
                    copied = false;
                    copyPending = false;
                    qrValue = "";
                    qrPath = "";
                    showCode.value = false;
                    paymentMethod.value = value;
                  }}
                />
                <TabPanel
                  tabs="entity-dew-method"
                  value={paymentMethod.value}
                  selected={() => paymentMethod.value}
                >
                  {address === undefined ? (
                    <Snackbar
                      id="entity-dew-topup-error"
                      open={() => addressError}
                      message={() => word("profile_dew_topup_error")}
                      closeLabel={() => t(props.locale(), "close")}
                      action={() => word("elist_refresh")}
                      onAction={() => {
                        addressRefreshAt = 0;
                        refreshed = false;
                      }}
                      autoHideDuration={0}
                    />
                  ) : paymentMethod.value === "other" ? (
                    <div className="entity-game-payment">
                      <section aria-label={word("dew_other_coin_title")}>
                        <h3>{word("dew_other_coin_title")}</h3>
                        <p>{word("dew_other_coin_help")}</p>
                        {intent !== undefined && intent.trocador !== "" ? (
                          <a
                            id="entity-dew-other-coin"
                            className="mui-filled"
                            href={intent.trocador}
                          >
                            {word("dew_other_coin_button")}
                          </a>
                        ) : (
                          <p>
                            {word(
                              "dew_other_coin_minimum",
                              String(intent?.minimumDew ?? "")
                            )}
                          </p>
                        )}
                      </section>
                    </div>
                  ) : payable ? (
                    <div className="entity-game-payment">
                      <h3>
                        {word(
                          paymentMethod.value === "bitcoin"
                            ? "dew_bitcoin_only"
                            : "dew_monero_only"
                        )}
                      </h3>
                      <div className="entity-dew-quote">
                        <span>{DewFormat(atomic, divisor)} {ticker}</span>
                        <span>· {selected.value} Dew</span>
                      </div>
                      <a className="entity-dew-wallet" href={uri}>
                        {word("dew_open_wallet")}
                      </a>
                      <div className="entity-dew-tools">
                        <button onClick={copyAddress}>
                          {copied
                            ? t(props.locale(), "copied")
                            : word("profile_copy_address")}
                        </button>
                        {shovey && (
                          <button
                            id="entity-dew-toggle-qr"
                            aria-expanded={showCode.value}
                            onClick={() => {
                              showCode.value = !showCode.value;
                            }}
                          >
                            {word(showCode.value ? "dew_hide_qr" : "dew_show_qr")}
                          </button>
                        )}
                      </div>
                      {expanded && (
                        <div className="entity-dew-scan">
                          <svg
                            className="entity-game-qr"
                            width={224}
                            height={224}
                            viewBox={"-4 -4 " + (qrSize + 8) + " " + (qrSize + 8)}
                            shape-rendering="crispEdges"
                            role="img"
                            aria-label={uri}
                          >
                            <rect
                              x={-4}
                              y={-4}
                              width={qrSize + 8}
                              height={qrSize + 8}
                              fill="#ffffff"
                            />
                            <path d={qrPath} fill="#000000" />
                          </svg>
                          <p className="entity-game-address" dir="ltr">
                            {address.address}
                          </p>
                        </div>
                      )}
                      <p>
                        {word("dew_direct_topup_help", String(address.confirmations))}
                      </p>
                      {minimum}
                    </div>
                  ) : (
                    minimum
                  )}
                  {deposits !== undefined &&
                    deposits.map((deposit, index) => (
                      <div className="entity-dew-receipt" key={String(index)}>
                        <div>{deposit.day} · {depositStatus(deposit.status)}</div>
                        <div>
                          {DewFormat(deposit.atomic, divisor)} {ticker} · {DewFormat(deposit.units)} Dew
                        </div>
                        <div>{word("profile_dew_confirmations")} {deposit.confirmations}</div>
                      </div>
                    ))}
                </TabPanel>
              </div>
            ) : undefined}
          </div>
        )}
        {dewPage.value === "buy" && walletFunding}
        {buying() && signedInAccount.value === "" && (
          <div className="entity-game-card">
            <p>{word("profile_dew_guest")}</p>
            {accountButtons()}
          </div>
        )}
        {stored() && dewPage.value === "plans" && plan !== undefined && (
          <div className="entity-game-card">
            <h2>{word("profile_dew_plans")}</h2>
            <p>{word("profile_dew_rates")}</p>
            <p>{word("profile_dew_plan_switch")}</p>
            <Snackbar
              id="entity-dew-purchase-pending"
              open={() => pending}
              message={() => word("profile_dew_purchase_pending")}
              closeLabel={() => t(props.locale(), "close")}
              autoHideDuration={0}
            />
            {pending && (
              <button
                disabled={busy}
                onClick={() => {
                  if (purchase !== undefined) {
                    purchase.retry();
                  }
                }}
              >
                {word("elist_refresh")}
              </button>
            )}
            <Snackbar
              id="entity-dew-purchase-error"
              open={() =>
                purchase !== undefined &&
                (purchase.state() === "failed" || purchase.state() === "storage-error")
              }
              message={() => word("profile_dew_node_error")}
              closeLabel={() => t(props.locale(), "close")}
              autoHideDuration={8000}
            />
            {!plan.storageEnabled && <p>{word("profile_dew_disabled")}</p>}
            {plan.storageEnabled &&
              plan.plans.map((offer) => (
                <div key={offer.size} className="entity-game-storage">
                  <h3>{offer.size}</h3>
                  {["monthly", "yearly"].map((period) => {
                    const cost =
                        period === "monthly" ? offer.monthlyUnits : offer.yearlyUnits,
                      key = offer.size + ":" + period;
                    return (
                      <div key={key}>
                        <button
                          disabled={busy || pending || cost > plan.balance.units}
                          onClick={() => {
                            confirming.value = key;
                          }}
                        >
                          {word(
                            period === "monthly"
                              ? "profile_dew_month"
                              : "profile_dew_year",
                            DewFormat(cost)
                          )}
                        </button>
                        {cost > plan.balance.units && (
                          <p>{word("profile_dew_funds")}</p>
                        )}
                        {confirming.value === key && (
                          <button
                            className="mui-filled"
                            onClick={() => {
                              if (
                                current() &&
                                purchase !== undefined &&
                                purchase.begin(offer.size, period)
                              ) {
                                confirming.value = "";
                              }
                            }}
                          >
                            {word("profile_dew_confirm_purchase")}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
          </div>
        )}
      </section>
    );
  };
  const actions = (
    <div className="entity-game-actions">
      <ProfileAction
        id="entity-dew"
        label={() => "Dew"}
        icon={
          <GameIcon path="M12 2C10 6 5 10 5 15A7 7 0 0 0 19 15C19 10 14 6 12 2ZM9 15C9 17 10 18 12 18" />
        }
        onActivate={() => choose("dew")}
      />
      {props.social !== false && (
        <ProfileAction
          id="entity-leaderboard"
          label={() => word("profile_leaderboard_title")}
          icon={<GameIcon path="M2 20V10H8V20M8 20V4H16V20M16 13H22V20H2" />}
          onActivate={() => choose("leaderboard")}
        />
      )}
      {props.social !== false && (
        <ProfileAction
          id="entity-invite-code"
          label={() => word("referral_code")}
          icon={
            <GameIcon path="M3 5H21V9A3 3 0 0 0 21 15V19H3V15A3 3 0 0 0 3 9ZM14 5V7M14 11V13M14 17V19" />
          }
          onActivate={() => choose("referrals")}
        />
      )}
    </div>
  );
  const profileContent = props.profileScreen(
    () => section.value === "profile",
    actions
  );
  const referralsContent = <div className="entity-game-content">{referrals.view}</div>;
  return (
    <div
      className={
        props.app === "shovey"
          ? "entity-game-panels entity-host-back"
          : "entity-game-panels"
      }
      onFrame={frame}
    >
      {section.value === "profile" ? (
        profileContent
      ) : section.value === "referrals" ? (
        referralsContent
      ) : (
        <div className="entity-game-content">
          {props.panelHeader}
          {!connected() || (section.value === "dew" && currentOrigin() !== DewNode) ? (
            <div className="entity-game-card">
              {props.app === "shovey" && section.value === "dew" && <DewGem />}
              <h2>
                {section.value === "dew" ? "Dew" : word("profile_leaderboard_title")}
              </h2>
              {!connected() && <p>{word("profile_dew_account")}</p>}
              {connected() && (
                <p>
                  {word(
                    props.storage
                      ? "profile_dew_connect"
                      : "profile_dew_connect_balance"
                  )}
                </p>
              )}
              {connected() ? (
                <button onClick={() => choose("profile")}>
                  {t(props.locale(), "profile")}
                </button>
              ) : (
                accountButtons()
              )}
            </div>
          ) : section.value === "dew" ? (
            showDew()
          ) : (
            showRanks()
          )}
          {accountDialog}
        </div>
      )}
    </div>
  );
}
