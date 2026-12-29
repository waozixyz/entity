import {
  pumpCompletionQueues,
  queuedCompletions,
  acknowledgeCompletion,
  submitCompletion
} from "./game-completions";
import { start, poll, cancel } from "ziran/http/text";
import type { Request, Result } from "ziran/http/text";
import { parseJson, randomId } from "ziran";
import { sessionValid } from "ziran/mesh/session";
import { startAccountRequest } from "ziran/mesh/account-request";
import type { AccountRequestOperation } from "ziran/mesh/account-request";
import { parseRewardClaim } from "ziran/mesh/rewards";
import { readGameProgress } from "./game-progress";
import { localDate } from "ziran/time/time";
import type { DocumentWrite } from "ziran/storage/documents";
import { isObject } from "ziran/json/json";
import type { ProfileSyncDeps, ProfileSyncScope } from "./sync";
import type { Device } from "ziran/mesh/records";
import {
  ownerAuthorizationRoute,
  startOwnerAuthorization
} from "ziran/mesh/authorization";
import type { OwnerAuthorizationOperation } from "ziran/mesh/authorization";

function chars(
  value: unknown,
  alphabet: string,
  minimum: number,
  maximum: number
): value is string {
  if (typeof value !== "string" || value.length < minimum || value.length > maximum) {
    return false;
  }
  for (let i = 0; i < value.length; i++) {
    if (!alphabet.includes(value[i])) {
      return false;
    }
  }
  return true;
}

interface Job {
  method: "GET" | "POST" | "PUT";
  path: string;
  body: string;
  state: string;
  id: number;
  status: number;
  answer: unknown;
  raw: string;
  signedApp?: string;
  authorization?: OwnerAuthorizationOperation;
}

let deps: ProfileSyncDeps | undefined, scope: ProfileSyncScope | undefined;
let signingDevice: (() => Device | undefined) | undefined;
let scopeKey = "",
  jobs: Job[] = [];
let reward: AccountRequestOperation | undefined,
  rewardName = "",
  rewardAnswer = '{"status":"idle"}';
let coinJob: Job | undefined;
let shopJob: Job | undefined,
  shopMode = "",
  shopStatus = "idle",
  loaded = false;
let owned = 0,
  coins = 0,
  packs = 0,
  cursor = 0,
  stagedOwned = 0,
  stagedCoins = 0,
  stagedPacks = 0;
let price = 0,
  grant = "",
  grantOrigin = "",
  expiry = 0,
  grantStatus = "idle",
  purchase = "";
let publication: Job | undefined,
  publicationId = "";
let balanceJob: Job | undefined,
  balance = -1,
  balanceAt = 0;

interface Stats {
  skin: number;
  solved: number;
  ack: string;
}

let stats: Stats | undefined,
  statsText = "",
  statsMissing = true;
let statsWrite: DocumentWrite | undefined,
  statsSnapshot = "",
  statsJob: Job | undefined,
  statsSent = "";
let panelJobs: { [key: string]: Job | undefined } = {};
let completionRetry: { [key: string]: number | undefined } = {};
let statsRetry = 0;
let completionJobs: { [key: string]: Job | undefined } = {};

interface GameTransport {
  start: (request: Request) => Result;
  poll: (id: number) => Result;
  cancel: (id: number) => Result;
}

let wire: GameTransport = { start, poll, cancel };

export function connectGameServices(
  value: ProfileSyncDeps,
  transport?: GameTransport,
  device?: () => Device | undefined
) {
  deps = value;
  signingDevice = device;
  wire = transport === undefined ? { start, poll, cancel } : transport;
}

function object(text: string): Record<string, unknown> | undefined {
  const parsed = parseJson(text);
  return parsed.ok && isObject(parsed.value) ? parsed.value : undefined;
}

function int(value: unknown, low = 0, high = 9007199254740991): value is number {
  return (
    typeof value === "number" &&
    Math.floor(value) === value &&
    value >= low &&
    value <= high
  );
}

function owner(): string {
  return scope === undefined ? "" : scope.owner;
}

function connected(): boolean {
  return scope !== undefined && scope.current();
}

function job(method: "GET" | "POST" | "PUT", path: string, body: string): Job {
  const value: Job = {
    method,
    path,
    body,
    state: "pending",
    id: 0,
    status: 0,
    answer: undefined,
    raw: ""
  };
  jobs.push(value);
  return value;
}

function accept(value: Job, result: Result) {
  if (result.state === "started") {
    value.id = result.id;
  } else if (result.state === "done") {
    if (result.status === 401 && deps !== undefined) {
      deps.session.value = undefined;
    }
    value.id = 0;
    value.status = result.status;
    value.answer = object(result.body);
    value.raw = result.body;
    value.state = "done";
  } else if (result.state !== "pending") {
    value.id = 0;
    value.state = "failed";
  }
}

function reset() {
  for (let i = 0; i < jobs.length; i++) {
    jobs[i].authorization?.cancel();
    if (jobs[i].id > 0) {
      wire.cancel(jobs[i].id);
    }
  }
  if (reward !== undefined) {
    reward.cancel();
  }
  jobs = [];
  reward = undefined;
  rewardName = "";
  rewardAnswer = '{"status":"idle"}';
  coinJob = undefined;
  shopJob = undefined;
  shopMode = "";
  shopStatus = "idle";
  loaded = false;
  owned = 0;
  coins = 0;
  packs = 0;
  cursor = 0;
  stagedOwned = 0;
  stagedCoins = 0;
  stagedPacks = 0;
  price = 0;
  grant = "";
  grantOrigin = "";
  expiry = 0;
  grantStatus = "idle";
  purchase = "";
  completionJobs = {};
  completionRetry = {};
  panelJobs = {};
  statsRetry = 0;
  balanceJob = undefined;
  balance = -1;
  balanceAt = 0;
  stats = undefined;
  statsWrite = undefined;
  statsJob = undefined;
  statsText = "";
  statsMissing = true;
  statsSnapshot = "";
  statsSent = "";
}

function receipt(row: Record<string, unknown>): number {
  if (
    row.account_id !== owner() ||
    (row.app_id !== "shovey" && row.app_id !== "entity") ||
    row.asset_id !== "waozi:token" ||
    row.event_type !== "debit"
  ) {
    return 0;
  }
  if (
    row.source_type === "spend" &&
    row.source_ref === "shovey.night:skin-shovey-night-v1" &&
    row.amount_delta === -10000000
  ) {
    return 13;
  }
  if (
    row.source_type === "spend" &&
    row.source_ref === "shovey.crystal:skin-shovey-crystal-v1" &&
    row.amount_delta === -30000000
  ) {
    return 14;
  }
  if (
    row.source_type === "unlock" &&
    row.source_ref === "shovey.island" &&
    (row.amount_delta === -85000000 || row.amount_delta === -51000000)
  ) {
    return 15;
  }
  return 0;
}

function coinReceipt(row: Record<string, unknown>): number {
  if (
    row.account_id !== owner() ||
    (row.app_id !== "shovey" && row.app_id !== "entity") ||
    row.asset_id !== "waozi:token" ||
    row.event_type !== "debit" ||
    row.source_type !== "spend" ||
    typeof row.source_ref !== "string"
  ) {
    return 0;
  }
  const prices = [10000000, 25000000, 50000000],
    historical = [2000000, 5000000, 10000000],
    amounts = [150, 400, 900];
  for (let i = 0; i < 3; i++) {
    const prefix = "shovey.coins:coins-shovey-" + (i + 1) + "-",
      ref = row.source_ref;
    if (!ref.startsWith(prefix) || !ref.endsWith("-v1")) {
      continue;
    }
    const digits = ref.slice(prefix.length, ref.length - 3);
    if (
      !chars(digits, "0123456789", 1, 16) ||
      digits[0] === "0" ||
      !int(Number(digits), 1)
    ) {
      return 0;
    }
    if (row.amount_delta === -prices[i] || row.amount_delta === -historical[i]) {
      return amounts[i];
    }
  }
  return 0;
}

function ledger() {
  shopMode = "ledger";
  shopJob = job("GET", "/api/v1/tokens/ledger?since=" + cursor + "&limit=100", "");
  shopStatus = "pending";
}

function restore() {
  cursor = 0;
  stagedOwned = 0;
  stagedCoins = 0;
  stagedPacks = 0;
  ledger();
}

function base64url(text: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let encoded = "",
    accumulator = 0,
    bits = 0;
  for (let i = 0; i < text.length; i++) {
    accumulator = (accumulator << 8) | text.charCodeAt(i);
    bits += 8;
    while (bits >= 6) {
      bits -= 6;
      encoded += alphabet[(accumulator >>> bits) & 63];
    }
  }
  if (bits > 0) {
    encoded += alphabet[(accumulator << (6 - bits)) & 63];
  }
  return encoded;
}

function grantRead(answer: Record<string, unknown>): boolean {
  const token = answer.grant,
    until = answer.expires_at,
    now = Math.floor(Date.now() / 1000);
  if (
    typeof token !== "string" ||
    !int(until, now + 1, now + 3600) ||
    token.length < 88 ||
    token.length >= 512 ||
    scope === undefined
  ) {
    return false;
  }
  // The package node verifies the signature. Bind its canonical opaque
  // payload here: the node signs mesh-pack-grant-v1, and accepted the
  // retired daochi-pack-grant-v1 domain while older nodes still issue it.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const domains = ["mesh-pack-grant-v1", "daochi-pack-grant-v1"];
  for (let i = 0; i < domains.length; i++) {
    const prefix = base64url(domains[i] + "\nshovey.island\n" + until) + ".";
    if (
      token.startsWith(prefix) &&
      token.length === prefix.length + 86 &&
      chars(token.slice(prefix.length), alphabet, 86, 86)
    ) {
      grant = token;
      grantOrigin = scope.origin;
      expiry = until;
      return true;
    }
  }
  return false;
}

function pumpShop() {
  const value = shopJob;
  if (value === undefined || value.state === "pending") {
    return;
  }
  shopJob = undefined;
  shopStatus = "failed";
  const answer = value.answer;
  if (shopMode === "grant") {
    grantStatus =
      value.status === 401 ? "signin" : value.status === 403 ? "unowned" : "failed";
    if (
      value.state === "done" &&
      value.status === 200 &&
      isObject(answer) &&
      grantRead(answer)
    ) {
      grantStatus = "done";
    }
    shopStatus = grantStatus;
    return;
  }
  if (value.state !== "done" || !isObject(answer)) {
    return;
  }
  if (shopMode === "quote" && value.status === 200 && Array.isArray(answer.products)) {
    for (let i = 0; i < answer.products.length && i < 8; i++) {
      const row = answer.products[i];
      if (
        isObject(row) &&
        row.product === "shovey.island" &&
        row.regular_price_units === 85000000 &&
        (row.price_units === 85000000 || row.price_units === 51000000)
      ) {
        price = row.price_units as number;
        shopStatus = "done";
        return;
      }
    }
  } else if (shopMode === "purchase") {
    if (value.status === 402 || value.status === 409) {
      shopStatus =
        purchase === "shovey.island" && value.status === 409
          ? "price_changed"
          : "insufficient";
      if (shopStatus === "price_changed") {
        price = 0;
      }
      return;
    }
    if (value.status !== 200) {
      return;
    }
    if (purchase === "shovey.island") {
      restore();
      return;
    }
    if (!isObject(answer.receipt)) {
      return;
    }
    if (purchase === "shovey.night" || purchase === "shovey.crystal") {
      const expected = purchase === "shovey.night" ? 13 : 14;
      if (receipt(answer.receipt) !== expected) {
        return;
      }
      owned |= 1 << expected;
    } else {
      const amount = coinReceipt(answer.receipt);
      if (amount <= 0 || coins + amount > 1000000000) {
        return;
      }
      coins += amount;
      packs++;
    }
    shopStatus = "done";
  } else if (shopMode === "ledger" && value.status === 200) {
    const events = answer.events;
    if (events === null) {
      owned = stagedOwned;
      coins = stagedCoins;
      packs = stagedPacks;
      loaded = true;
      shopStatus = "done";
      return;
    }
    if (!Array.isArray(events) || events.length > 100) {
      return;
    }
    for (let i = 0; i < events.length; i++) {
      const row = events[i];
      if (!isObject(row) || !int(row.ledger_seq, cursor + 1)) {
        return;
      }
      cursor = row.ledger_seq;
      const product = receipt(row),
        amount = coinReceipt(row);
      if (product > 0) {
        stagedOwned |= 1 << product;
      }
      stagedCoins += amount;
      if (amount > 0) {
        stagedPacks++;
      }
      if (stagedCoins > 1000000000) {
        return;
      }
    }
    if (events.length === 100) {
      ledger();
      return;
    }
    owned = stagedOwned;
    coins = stagedCoins;
    packs = stagedPacks;
    loaded = true;
    shopStatus = "done";
  }
}

export function pumpGameServices(
  selected: ProfileSyncScope | undefined,
  syncFailed: boolean
): boolean {
  const key = selected === undefined ? "" : selected.owner + "\n" + selected.origin;
  if (key !== scopeKey) {
    reset();
    scopeKey = key;
  }
  scope = selected;
  const d = deps,
    s = scope;
  if (d !== undefined) {
    pumpCompletionQueues(d.storage);
  }
  if (d !== undefined && s !== undefined && s.current()) {
    const pending = queuedCompletions(d.storage, s.owner);
    // Count outstanding requests across the whole queue before filling slots.
    // A refused proof keeps its retry deadline without blocking later wins.
    let available = 8;
    for (let i = 0; i < pending.length; i++) {
      const entry = pending[i],
        current = completionJobs[entry.id];
      if (current === undefined) {
        continue;
      } else if (current.state === "pending") {
        available--;
      } else if (
        current.state === "done" &&
        current.status === 200 &&
        isObject(current.answer) &&
        typeof current.answer.id === "string" &&
        typeof current.answer.created === "boolean"
      ) {
        acknowledgeCompletion(d.storage, s.owner, entry.id);
      } else {
        completionJobs[entry.id] = undefined;
        completionRetry[entry.id] = d.now() + 30;
      }
    }
    for (let i = 0; i < pending.length && available > 0; i++) {
      const entry = pending[i];
      if (completionJobs[entry.id] === undefined && d.now() >= (completionRetry[entry.id] ?? 0)) {
        completionJobs[entry.id] = job("POST", "/api/v1/game-completions", entry.body);
        available--;
      }
    }
    const client = d.client(),
      session = d.session.value;
    const valid =
      client.state === "ready" &&
      session !== undefined &&
      session.origin === s.origin &&
      session.accountId === s.owner &&
      session.clientId === client.id &&
      sessionValid(session.value, d.now());
    for (let i = 0; i < jobs.length; i++) {
      const value = jobs[i];
      if (value.state !== "pending") {
        continue;
      }
      if (value.authorization !== undefined) {
        const response = value.authorization.poll();
        if (response.state === "ready") {
          value.state = "done";
          value.status = response.status;
          value.raw = response.body;
          value.answer = object(response.body);
          value.authorization = undefined;
          if (response.status === 401) {
            d.session.value = undefined;
          }
        } else if (response.state !== "pending") {
          value.authorization = undefined;
          value.state = "failed";
        }
      } else if (value.id > 0) {
        accept(value, wire.poll(value.id));
      } else if (
        valid &&
        client.state === "ready" &&
        session !== undefined &&
        value.signedApp !== undefined
      ) {
        const device = signingDevice?.();
        if (device === undefined) {
          value.state = "failed";
          continue;
        }
        value.authorization = startOwnerAuthorization(
          {
            origin: s.origin,
            account: { accountId: s.owner, clientId: client.id },
            appId: value.signedApp,
            session,
            device,
            sign: (message) => {
              const signed = d.keys.sign(s.keys.privateKey, message);
              return signed.ok ? signed.signature : undefined;
            },
            now: d.now,
            random: () => randomId() + randomId(),
            path: value.path,
            body: value.body,
            maxBytes: 65536
          },
          wire
        );
      } else if (valid && session !== undefined) {
        accept(
          value,
          wire.start({
            method: value.method,
            url: s.origin + value.path,
            body: value.body,
            headers: [
              { name: "Authorization", value: "Bearer " + session.value.token },
              { name: "Content-Type", value: "application/json" }
            ],
            timeout: 20000,
            maxBytes: 1048544
          })
        );
      } else if (value === shopJob && (syncFailed || client.state === "error")) {
        // A failed login leaves no session for this request. Use the normal
        // shop failure result so the player can retry after reconnecting.
        value.state = "failed";
      }
    }
    if (reward !== undefined) {
      const result = reward.poll();
      if (result.state === "ready") {
        const claim = parseRewardClaim(result.body);
        rewardAnswer =
          claim === undefined
            ? JSON.stringify({
                status: "failed",
                owner: s.owner,
                reward: rewardName
              })
            : JSON.stringify({
                status: "done",
                owner: s.owner,
                reward: rewardName,
                credited: claim.credited,
                units: claim.units,
                balance: claim.balance
              });
        if (claim !== undefined) {
          balance = claim.balance;
        }
        reward = undefined;
      } else if (result.state !== "pending") {
        rewardAnswer = JSON.stringify({
          status:
            result.state === "error" && result.status === 403 ? "ineligible" : "failed",
          reward: rewardName,
          owner: s.owner
        });
        reward = undefined;
      }
    }
  }
  if (publication !== undefined && publication.state === "pending") {
    if (publication.id > 0) {
      accept(publication, wire.poll(publication.id));
    } else {
      accept(
        publication,
        wire.start({
          method: "GET",
          url: "https://api.waozi.xyz" + publication.path,
          body: "",
          headers: [],
          timeout: 20000,
          maxBytes: 1048544
        })
      );
    }
  }
  if (expiry > 0 && Math.floor(Date.now() / 1000) >= expiry) {
    grant = "";
    grantOrigin = "";
    expiry = 0;
    grantStatus = "expired";
  }
  pumpShop();
  pumpBalance();
  pumpStats();
  const pendingJobs: Job[] = [];
  for (let i = 0; i < jobs.length; i++) {
    if (jobs[i].state === "pending") {
      pendingJobs.push(jobs[i]);
    }
  }
  jobs = pendingJobs;
  return false;
}

// The game owns the durable history. Only acknowledge the exact batch that
// the selected account's node accepted, including replays after a restart.
export function gameCoins(request: string): string {
  if (request === "new") {
    return randomId();
  }
  if (!connected()) {
    return "unavailable";
  }
  const batch = object(request);
  if (
    batch === undefined ||
    batch.owner !== owner() ||
    !Array.isArray(batch.events) ||
    batch.events.length === 0 ||
    batch.events.length > 100
  ) {
    return "rejected";
  }
  const body = JSON.stringify({ game: "shovey", events: batch.events });
  const previous = coinJob;
  if (previous !== undefined) {
    if (previous.state === "pending") {
      return "pending";
    }
    coinJob = undefined;
    if (previous.body === body) {
      const result = previous.answer;
      return previous.status === 200 &&
        isObject(result) &&
        int(result.stored) &&
        int(result.known) &&
        result.stored + result.known === batch.events.length
        ? "done"
        : "failed";
    }
  }
  coinJob = job("POST", "/api/v1/game-coins", body);
  return "pending";
}

export function gameShop(request: string): string {
  if (!connected()) {
    return JSON.stringify({
      status: "signin",
      owner: "",
      connected: false,
      shovey_owned: 0,
      shovey_coins: 0,
      island_owned: false
    });
  }
  const busy = shopJob !== undefined;
  if (request === "shovey.island.grant" || request === "shovey.island.grant.status") {
    if (request === "shovey.island.grant" && !busy && grantStatus !== "done") {
      shopMode = "grant";
      grantStatus = "pending";
      shopJob = job("POST", "/api/v1/unlocks/grant", '{"product":"shovey.island"}');
    }
    return JSON.stringify({
      status: grantStatus,
      owner: owner(),
      product: "shovey.island",
      grant,
      expires_at: expiry,
      origin: grantOrigin
    });
  }
  if (!busy) {
    if (
      request === "refresh" ||
      (request === "status" && !loaded && shopStatus === "idle")
    ) {
      restore();
    } else if (request === "shovey.island.quote") {
      price = 0;
      shopMode = "quote";
      shopStatus = "pending";
      shopJob = job("GET", "/api/v1/unlocks/products", "");
    } else if (request === "shovey.night" || request === "shovey.crystal") {
      const bit = request === "shovey.night" ? 13 : 14;
      if ((owned & (1 << bit)) !== 0) {
        shopStatus = "done";
      } else if (!loaded) {
        restore();
      } else {
        purchase = request;
        shopMode = "purchase";
        shopStatus = "pending";
        shopJob = job(
          "POST",
          "/api/v1/tokens/spend",
          JSON.stringify({
            app_id: "shovey",
            asset_id: "waozi:token",
            amount: bit === 13 ? 10000000 : 30000000,
            action: request,
            idempotency_key:
              bit === 13 ? "skin-shovey-night-v1" : "skin-shovey-crystal-v1"
          })
        );
      }
    } else if (
      request.length === 14 &&
      request.startsWith("shovey-coins:") &&
      "123".includes(request[13])
    ) {
      if (!loaded) {
        restore();
      } else {
        const pack = Number(request.slice(13)),
          prices = [10000000, 25000000, 50000000];
        purchase = "shovey.coins";
        shopMode = "purchase";
        shopStatus = "pending";
        shopJob = job(
          "POST",
          "/api/v1/tokens/spend",
          JSON.stringify({
            app_id: "shovey",
            asset_id: "waozi:token",
            amount: prices[pack - 1],
            action: purchase,
            idempotency_key: "coins-shovey-" + pack + "-" + (packs + 1) + "-v1"
          })
        );
      }
    } else if (request.startsWith("shovey.island:")) {
      const expected = Number(request.slice(14));
      if (price <= 0 || expected !== price) {
        shopStatus = "price_changed";
      } else {
        purchase = "shovey.island";
        shopMode = "purchase";
        shopStatus = "pending";
        shopJob = job(
          "POST",
          "/api/v1/unlocks",
          JSON.stringify({ product: "shovey.island", expected_units: price })
        );
      }
    }
  }
  return JSON.stringify({
    status: shopJob === undefined ? shopStatus : "pending",
    owner: owner(),
    connected: true,
    shovey_owned: owned & ((1 << 13) | (1 << 14)),
    shovey_coins: coins,
    island_owned: (owned & (1 << 15)) !== 0,
    island_price_units: price,
    island_regular_price_units: 85000000,
    island_discount_percent: price === 51000000 ? 40 : 0,
    special_skins: true
  });
}

export function dew(request: string): string {
  const d = deps,
    s = scope;
  if (request === "balance" || request === "refresh") {
    if (!connected()) {
      return '{"connected":false,"units":0}';
    }
    if (
      balanceJob === undefined &&
      (request === "refresh" || Date.now() >= balanceAt)
    ) {
      balanceJob = job("GET", "/api/v1/storage/plan", "");
      balanceAt = Date.now() + 15000;
    }
    return JSON.stringify({ connected: true, units: balance });
  }
  if (request.startsWith("claim:")) {
    if (d === undefined || s === undefined || !s.current()) {
      return '{"status":"signin"}';
    }
    if (reward !== undefined) {
      return '{"status":"busy"}';
    }
    const name = request.slice(6),
      client = d.client(),
      session = d.session.value;
    if (name !== "shovey.secret-chest" && name !== "shovey.campaign-complete") {
      return '{"status":"failed"}';
    }
    if (
      client.state !== "ready" ||
      session === undefined ||
      session.origin !== s.origin ||
      session.accountId !== s.owner ||
      session.clientId !== client.id
    ) {
      return '{"status":"busy"}';
    }
    rewardName = name;
    rewardAnswer = JSON.stringify({
      status: "pending",
      reward: name,
      owner: s.owner
    });
    reward = startAccountRequest(
      {
        origin: s.origin,
        identity: {
          accountId: s.owner,
          publicKey: s.keys.publicKey,
          clientId: client.id,
          restore: false
        },
        session,
        sign: (message) => {
          const value = d.keys.sign(s.keys.privateKey, message);
          return value.ok ? value.signature : undefined;
        },
        now: d.now
      },
      {
        method: "POST",
        path: "/api/v1/rewards",
        body: JSON.stringify({ reward: name })
      },
      wire
    );
  }
  return rewardAnswer;
}

export function publications(request: string): string {
  if (
    chars(request, "0123456789abcdef", 32, 32) &&
    (publication === undefined || publication.state !== "pending")
  ) {
    publicationId = request;
    publication = {
      method: "GET",
      path: "/api/v1/publications/" + request,
      body: "",
      state: "pending",
      id: 0,
      status: 0,
      answer: undefined,
      raw: ""
    };
  }
  if (publication === undefined) {
    return '{"status":"idle"}';
  }
  return JSON.stringify({
    status:
      publication.state === "done" && publication.status === 200
        ? "done"
        : publication.state === "pending"
          ? "pending"
          : "failed",
    id: publicationId,
    response: publication.answer,
    body: publication.raw
  });
}

export function completions(request: string): string {
  if (deps === undefined) {
    return '{"status":"unavailable"}';
  }
  return submitCompletion(deps.storage, owner(), request);
}

function pumpBalance() {
  const value = balanceJob;
  if (value === undefined || value.state === "pending") {
    return;
  }
  balanceJob = undefined;
  const body = value.answer;
  if (
    value.state === "done" &&
    value.status === 200 &&
    isObject(body) &&
    body.account_id === owner() &&
    body.asset_id === "waozi:token" &&
    body.units_per_dew === 1000000 &&
    isObject(body.plan) &&
    int(body.plan.balance)
  ) {
    balance = body.plan.balance as number;
  }
}

function statsName(): string {
  return "game-stats." + owner() + ".shovey.json";
}

function statsRead(): boolean {
  const d = deps;
  if (d === undefined || !connected() || !d.storage.ready()) {
    return false;
  }
  if (stats !== undefined) {
    return true;
  }
  const read = d.storage.read(statsName());
  if (!read.ok) {
    return false;
  }
  if (read.missing) {
    stats = { skin: -1, solved: 0, ack: "" };
  } else {
    const value = object(read.text);
    if (
      value === undefined ||
      !int(value.skin, -1, 20) ||
      !int(value.solved, 0, 4096) ||
      typeof value.ack !== "string"
    ) {
      return false;
    }
    stats = {
      skin: value.skin as number,
      solved: value.solved as number,
      ack: value.ack
    };
  }
  statsText = read.text;
  statsMissing = read.missing;
  return true;
}

function saveStats(): boolean {
  const d = deps,
    value = stats;
  if (d === undefined || value === undefined) {
    return false;
  }
  if (statsWrite !== undefined) {
    if (statsWrite.failed()) {
      statsWrite = undefined;
      return false;
    }
    if (!statsWrite.done() && !statsWrite.conflict()) {
      return false;
    }
    if (statsWrite.conflict()) {
      const read = d.storage.read(statsName());
      if (!read.ok) {
        return false;
      }
      const current = read.missing ? undefined : object(read.text);
      if (!read.missing && (current === undefined || !int(current.solved, 0, 4096))) {
        return false;
      }
      if (current !== undefined) {
        value.solved = Math.max(value.solved, current.solved as number);
      }
      statsText = read.text;
      statsMissing = read.missing;
    } else {
      statsText = statsSnapshot;
      statsMissing = false;
    }
    statsWrite = undefined;
  }
  const text = JSON.stringify(value);
  if (!statsMissing && text === statsText) {
    return true;
  }
  statsSnapshot = text;
  statsWrite = d.storage.writeIf(
    statsName(),
    text,
    statsMissing ? { missing: true } : { text: statsText }
  );
  return false;
}

function pumpStats() {
  if (!statsRead() || stats === undefined || deps === undefined) {
    return;
  }
  const earned = readGameProgress(owner(), "shovey.classic");
  if (earned !== undefined) {
    let count = 0;
    for (let i = 0; i < earned.completed.length; i++) {
      if (earned.completed[i] === "1") {
        count++;
      }
    }
    stats.solved = Math.max(stats.solved, count);
  }
  const signature = stats.solved + ":" + stats.skin;
  if (statsJob !== undefined && statsJob.state !== "pending") {
    if (statsJob.state === "done" && statsJob.status === 200) {
      stats.ack = statsSent;
    } else {
      statsRetry = deps.now() + 30;
    }
    statsJob = undefined;
  }
  if (
    !saveStats() ||
    stats.solved === 0 ||
    stats.ack === signature ||
    statsJob !== undefined ||
    deps.now() < statsRetry
  ) {
    return;
  }
  const date = localDate(Math.floor(Date.now() / 1000));
  const metrics: unknown[] = [
    {
      practice: "shovey",
      metric: "levels",
      value: stats.solved,
      label: "" + stats.solved,
      local_date: date
    }
  ];
  if (stats.skin >= 0) {
    metrics.push({
      practice: "shovey",
      metric: "appearance",
      value: stats.skin + 1,
      local_date: date
    });
  }
  statsSent = signature;
  statsJob = job(
    "PUT",
    "/api/v1/profile/stats",
    JSON.stringify({ app: "inbe", metrics })
  );
}

export function leaderboard(request: string): string {
  if (!statsRead() || stats === undefined) {
    return '{"status":"unavailable"}';
  }
  if (request.startsWith("skin ")) {
    const digits = request.slice(5),
      skin = Number(digits);
    if (!chars(digits, "0123456789", 1, 2) || !int(skin, 0, 20)) {
      return '{"status":"rejected"}';
    }
    stats.skin = skin;
    return saveStats() ? '{"status":"saved"}' : '{"status":"pending"}';
  }
  return JSON.stringify({
    status: "done",
    owner: owner(),
    solved: stats.solved,
    skin: stats.skin
  });
}

// Fixed Entity panel routes share the current account session; callers never supply a URL.
// Optional purchase providers share the existing account/session lifecycle.
// Their URLs, protocol and UI stay inside their separately selected module.
export function providerRequest(
  key: string,
  method: string,
  path: string,
  body: string,
  refresh: boolean
): string {
  const identity = { owner: owner(), origin: scope?.origin ?? "" };
  if (!connected()) {
    return JSON.stringify({ status: "signin", code: 0, ...identity });
  }
  if (
    !chars(key, "abcdefghijklmnopqrstuvwxyz0123456789-_", 1, 64) ||
    (method !== "GET" && method !== "POST") ||
    (!path.startsWith("/api/v1/tokens/purchases/") &&
      path !== "/api/v1/lumi/telegram/link") ||
    path.includes("..") ||
    path.includes("#") ||
    path.includes("\\") ||
    path.includes("\r") ||
    path.includes("\n") ||
    path.length > 512 ||
    body.length > 65536 ||
    (method === "GET" && body !== "")
  ) {
    return JSON.stringify({ status: "failed", code: 0, ...identity });
  }
  const name = "provider:" + key;
  const signed = method === "POST" && path.startsWith("/api/v1/tokens/purchases/");
  const app = signed ? object(body)?.app_id : undefined;
  if (
    signed &&
    (!ownerAuthorizationRoute(path) ||
      !chars(app, "abcdefghijklmnopqrstuvwxyz0123456789-_", 1, 64))
  ) {
    return JSON.stringify({ status: "failed", code: 0, ...identity });
  }
  let value = panelJobs[name];
  if (
    value !== undefined &&
    (value.method !== method || value.path !== path || value.body !== body)
  ) {
    if (!refresh || value.state === "pending") {
      return JSON.stringify({ status: "failed", code: 0, ...identity });
    }
    value = undefined;
  }
  if (value === undefined || (refresh && value.state !== "pending")) {
    value = job(method as "GET" | "POST", path, body);
    value.signedApp = signed ? (app as string) : undefined;
    panelJobs[name] = value;
  }
  return JSON.stringify({
    status:
      value.state === "pending"
        ? "pending"
        : value.state === "done" && value.status >= 200 && value.status < 300
          ? "done"
          : "failed",
    code: value.status,
    body: value.answer,
    ...identity
  });
}

export function panelRequest(
  operation: string,
  body: string,
  refresh: boolean
): string {
  if (!connected()) {
    return JSON.stringify({ status: "signin", owner: "", code: 0 });
  }
  let path = "",
    method: "GET" | "POST" | "PUT" = "GET",
    payload = "";
  if (operation === "dew-account") {
    path = "/api/v1/storage/plan";
  } else if (operation === "dew-address") {
    path = "/api/v1/tokens/purchases/monero/address";
  } else if (operation === "dew-deposits") {
    path = "/api/v1/tokens/purchases/monero/deposits";
  } else if (operation === "dew-bitcoin-address") {
    path = "/api/v1/tokens/purchases/bitcoin/address";
  } else if (operation === "dew-bitcoin-deposits") {
    path = "/api/v1/tokens/purchases/bitcoin/deposits";
  } else if (operation === "friends") {
    path = "/api/v1/friends";
  } else if (operation === "shovey-ranks") {
    path = "/api/v1/friends/stats?app=inbe&practice=shovey&metric=levels";
  } else if (operation === "dew-buy-plan" || operation === "dew-retry-plan") {
    const value = object(body);
    if (
      value === undefined ||
      (value.size !== "1gb" && value.size !== "5gb") ||
      (value.period !== "monthly" && value.period !== "yearly") ||
      !chars(value.request_id, "0123456789abcdef", 32, 32)
    ) {
      return '{"status":"failed","code":0}';
    }
    path = "/api/v1/storage/plan";
    method = "POST";
    payload = JSON.stringify({
      size: value.size,
      period: value.period,
      request_id: value.request_id
    });
    // Both actions refer to the same durable purchase request and idempotency key.
    operation = "dew-buy-plan";
  } else if (operation === "dew-play-verify") {
    const value = object(body);
    if (
      value === undefined ||
      value.app_id !== "entity" ||
      !chars(
        value.package_name,
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.",
        3,
        255
      ) ||
      typeof value.product_id !== "string" ||
      (value.product_id !== "dew_10" &&
        value.product_id !== "dew_100" &&
        value.product_id !== "dew_500" &&
        value.product_id !== "dew_1000" &&
        value.product_id !== "dew_5000") ||
      typeof value.purchase_token !== "string" ||
      value.purchase_token.length < 8 ||
      value.purchase_token.length > 8192
    ) {
      return '{"status":"failed","code":0}';
    }
    method = "POST";
    path = "/api/v1/tokens/purchases/google/verify";
    payload = JSON.stringify({
      app_id: "entity",
      package_name: value.package_name,
      product_id: value.product_id,
      purchase_token: value.purchase_token
    });
  } else {
    return '{"status":"failed","code":0}';
  }
  if (method === "GET" && body !== "") {
    return '{"status":"failed","code":0}';
  }
  let value = panelJobs[operation];
  if (value === undefined || (refresh && value.state !== "pending")) {
    value = job(method, path, payload);
    panelJobs[operation] = value;
  }
  const result = value as Job;
  return JSON.stringify({
    status:
      result.state === "pending"
        ? "pending"
        : result.state === "done" && result.status >= 200 && result.status < 300
          ? "done"
          : "failed",
    code: result.status,
    body: result.answer,
    raw: result.raw,
    owner: owner()
  });
}
