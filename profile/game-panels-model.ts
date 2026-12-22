// Original Entity Dew contracts and pricing, kept pure for the hosted panels.
export const DewUnits = 1000000;
export const DewNode = "https://api.waozi.xyz";
export const Piconero = 1000000000000;
export const Satoshi = 100000000;
// The next direct top-up window: Bitcoin beside Monero, send amounts rounded to
// few digits, and the address shown before an amount is chosen. Off, the window
// offers Monero with the exact amount and only names the minimum below it.
export const NextTopups: boolean = false;
export const PackSizes = [10, 100, 500, 1000, 5000];
const OtherCoinAtomic = 10000000000;
const MaxExact = 9007199254740991;

export type Fields = { [key: string]: unknown };

export function fields(value: unknown): Fields {
  return value !== null && typeof value === "object" ? (value as Fields) : {};
}

export function amount(value: unknown): number {
  return typeof value === "number" &&
    value >= 0 &&
    value <= MaxExact &&
    Math.floor(value) === value
    ? value
    : -1;
}

export function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function usesAlphabet(
  value: string,
  alphabet: string,
  min: number,
  max: number
): boolean {
  if (value.length < min || value.length > max) {
    return false;
  }
  for (let i = 0; i < value.length; i++) {
    if (alphabet.indexOf(value.charAt(i)) < 0) {
      return false;
    }
  }
  return true;
}

export function asciiLower(value: string): string {
  let lower = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    lower +=
      code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : value.charAt(i);
  }
  return lower;
}

export const lettersAndDigits =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export function accountID(value: string): boolean {
  return usesAlphabet(value, "0123456789abcdef", 64, 64);
}

export function DewFormat(units: number, divisor = DewUnits, suffix = ""): string {
  if (amount(units) < 0 || amount(divisor) <= 0) {
    return "";
  }
  let shown = String(Math.floor(units / divisor));
  let remainder = units % divisor;
  if (remainder !== 0) {
    shown += ".";
    for (
      let factor = Math.floor(divisor / 10);
      factor > 0;
      factor = Math.floor(factor / 10)
    ) {
      shown += String(Math.floor(remainder / factor));
      remainder %= factor;
      if (remainder === 0) {
        break;
      }
    }
  }
  return suffix === "" ? shown : shown + " " + suffix;
}

export type Balance = { connected: boolean; units: number };

export function balanceText(balance: Balance): string {
  return balance.connected && amount(balance.units) >= 0
    ? DewFormat(balance.units)
    : "—";
}

export type StorageOffer = {
  size: string;
  limitBytes: number;
  monthlyUnits: number;
  yearlyUnits: number;
};
export type DewAccount = {
  balance: Balance;
  storageEnabled: boolean;
  usedBytes: number;
  limitBytes: number;
  expiresAt: number;
  freeBytes: number;
  planSize: string;
  plans: StorageOffer[];
};

export function parseAccount(value: unknown, owner: string): DewAccount | undefined {
  const data = fields(value);
  const plan = fields(data.plan);
  const units = amount(plan.balance);
  const usedBytes = amount(data.used_bytes);
  const limitBytes = amount(plan.limit_bytes);
  const expiresAt = amount(plan.expires_at);
  const freeBytes = amount(data.free_bytes);
  if (
    !accountID(owner) ||
    data.account_id !== owner ||
    data.asset_id !== "waozi:token" ||
    data.units_per_dew !== DewUnits ||
    typeof data.enabled !== "boolean" ||
    !Array.isArray(data.plans) ||
    units < 0 ||
    usedBytes < 0 ||
    limitBytes < 0 ||
    expiresAt < 0 ||
    freeBytes < 0
  ) {
    return undefined;
  }
  const plans: StorageOffer[] = [];
  const knownPlans = ["1gb", "5gb"];
  const rawPlans = data.plans as unknown[];
  for (let i = 0; i < knownPlans.length; i++) {
    const size = knownPlans[i];
    let offer: StorageOffer | undefined = undefined;
    for (let j = 0; j < rawPlans.length; j++) {
      const raw = fields(rawPlans[j]);
      if (raw.size !== size) {
        continue;
      }
      const limit = amount(raw.limit_bytes);
      const monthly = amount(raw.monthly_units);
      const yearly = amount(raw.yearly_units);
      if (limit < 0 || monthly < 0 || yearly < 0) {
        return undefined;
      }
      offer = { size, limitBytes: limit, monthlyUnits: monthly, yearlyUnits: yearly };
    }
    if (
      data.enabled &&
      (!offer ||
        offer.limitBytes <= freeBytes ||
        offer.monthlyUnits === 0 ||
        offer.yearlyUnits === 0)
    ) {
      return undefined;
    }
    if (offer) {
      plans.push(offer);
    }
  }
  return {
    balance: { connected: true, units },
    storageEnabled: data.enabled,
    usedBytes,
    limitBytes,
    expiresAt,
    freeBytes,
    planSize: plan.size === "1gb" || plan.size === "5gb" ? (plan.size as string) : "",
    plans
  };
}

export type Rate = { atomic: number; units: number };
export type Rates = { rate: Rate; usdCents: number };
export type Funding = {
  account: string;
  alias: string;
  address: string;
  rate: Rate;
  confirmations: number;
  minimumAtomic: number;
};

export function parseRates(value: unknown): Rates | undefined {
  const data = fields(value);
  const atomic = amount(data.xmr_atomic_units);
  const units = amount(data.token_units);
  const usdCents = amount(data.xmr_usd_cents);
  return atomic > 0 && units > 0 && usdCents >= 0
    ? { rate: { atomic, units }, usdCents }
    : undefined;
}

function parseCoinFunding(
  value: unknown,
  owner: string,
  bitcoin: boolean
): Funding | undefined {
  const data = fields(value);
  const account = text(data.account_id);
  const address = text(data.address);
  const rate = fields(data.rate);
  const atomic = amount(bitcoin ? rate.btc_atomic_units : rate.xmr_atomic_units);
  const units = amount(rate.token_units);
  const confirmations = amount(data.confirmations_required);
  const minimumAtomic = amount(data.minimum_atomic_amount);
  if (
    !accountID(account) ||
    (owner !== "" && account !== owner) ||
    data.asset_id !== "waozi:token" ||
    data.network !== "mainnet" ||
    !(bitcoin
      ? bitcoinAddress(address)
      : (address.charAt(0) === "4" || address.charAt(0) === "8") &&
        usesAlphabet(
          address,
          "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz",
          95,
          95
        )) ||
    atomic <= 0 ||
    units <= 0 ||
    confirmations <= 0 ||
    confirmations > 2147483647 ||
    minimumAtomic <= 0
  ) {
    return undefined;
  }
  const alias = text(data.alias);
  return {
    account,
    alias: alias.length < 40 ? alias : "",
    address,
    rate: { atomic, units },
    confirmations,
    minimumAtomic
  };
}

// Mainnet address syntax only; the wallet server validates generated checksums.
function bitcoinAddress(address: string): boolean {
  if (address.slice(0, 3) === "bc1") {
    return (
      (address.length === 42 || address.length === 62) &&
      usesAlphabet(address.slice(3), "qpzry9x8gf2tvdw0s3jn54khce6mua7l", 39, 59)
    );
  }
  return (
    (address.charAt(0) === "1" || address.charAt(0) === "3") &&
    usesAlphabet(
      address,
      "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz",
      26,
      35
    )
  );
}

export function parseFunding(value: unknown, owner: string): Funding | undefined {
  return parseCoinFunding(value, owner, false);
}

export function parseBitcoinFunding(
  value: unknown,
  owner: string
): Funding | undefined {
  return parseCoinFunding(value, owner, true);
}

export type Deposit = {
  atomic: number;
  units: number;
  confirmations: number;
  status: string;
  day: string;
};

export function parseDeposits(value: unknown): Deposit[] | undefined {
  const data = fields(value);
  if (!Array.isArray(data.deposits)) {
    return undefined;
  }
  const result: Deposit[] = [];
  const rawDeposits = data.deposits as unknown[];
  for (let i = 0; i < rawDeposits.length; i++) {
    const raw = fields(rawDeposits[i]);
    const atomic = amount(raw.amount_atomic);
    const confirmations = amount(raw.confirmations);
    const status = text(raw.status);
    if (atomic < 0 || confirmations < 0 || status.length === 0 || status.length >= 24) {
      continue;
    }
    const units = amount(raw.token_units);
    let stamp = text(raw.credited_at);
    if (stamp.length < 10) {
      stamp = text(raw.first_seen_at);
    }
    const day = stamp.slice(0, 10);
    const validDay =
      day.charAt(4) === "-" &&
      day.charAt(7) === "-" &&
      usesAlphabet(
        day.slice(0, 4) + day.slice(5, 7) + day.slice(8),
        "0123456789",
        8,
        8
      );
    result.push({
      atomic,
      units: Math.max(0, units),
      confirmations,
      status,
      day: validDay ? day : ""
    });
    if (result.length === 64) {
      break;
    }
  }
  return result;
}

function ceilProduct(value: number, scale: number, by: number, roundUp = true): number {
  if (amount(value) < 0 || amount(scale) < 0 || amount(by) <= 0) {
    return -1;
  }
  // Multiply the quotient and remainder separately, keeping every intermediate
  // exact even when the rate's unreduced product would exceed 2^53 - 1.
  let remainder = scale % by;
  let quotient = (scale - remainder) / by;
  let result = 0,
    rest = 0;
  while (value > 0) {
    const bit = value % 2;
    if (bit !== 0) {
      if (result > MaxExact - quotient) {
        return -1;
      }
      result += quotient;
      if (rest >= by - remainder) {
        rest -= by - remainder;
        result++;
      } else {
        rest += remainder;
      }
      if (amount(result) < 0) {
        return -1;
      }
    }
    value = (value - bit) / 2;
    if (value > 0) {
      quotient += quotient;
      if (remainder >= by - remainder) {
        remainder -= by - remainder;
        quotient++;
      } else {
        remainder += remainder;
      }
      if (amount(quotient) < 0) {
        return -1;
      }
    }
  }
  const rounded = result + (roundUp && rest > 0 ? 1 : 0);
  return amount(rounded) >= 0 ? rounded : -1;
}

export function packAtomic(dew: number, rate: Rate): number {
  if (
    amount(rate.atomic) <= 0 ||
    amount(rate.units) <= 0 ||
    amount(dew) <= 0 ||
    dew > 9999999
  ) {
    return -1;
  }
  return ceilProduct(dew * DewUnits, rate.atomic, rate.units);
}

export function dewAtLeast(atomic: number, rate: Rate): number {
  if (amount(rate.atomic) <= 0 || amount(rate.units) <= 0 || amount(atomic) <= 0) {
    return -1;
  }
  const units = ceilProduct(atomic, rate.units, rate.atomic);
  if (units < 0) {
    return -1;
  }
  const rest = units % DewUnits;
  return (units - rest) / DewUnits + (rest > 0 ? 1 : 0);
}

export function otherCoinMinimum(rate: Rate): number {
  const minimum = dewAtLeast(OtherCoinAtomic, rate);
  return minimum < 0 ? -1 : Math.max(100, minimum);
}

export function typedDew(value: string): number {
  return usesAlphabet(value, "0123456789", 1, 7) ? Number(value) : 0;
}

// Optional receiving estimates only. Keep the exact quote and credit arithmetic
// separate: choose the fewest significant digits with an upward change <= 1%.
export function cleanSendAtomic(atomic: number): number {
  if (amount(atomic) <= 0) {
    return -1;
  }
  let step = 1;
  while (atomic / step >= 100) {
    step *= 10;
  }
  while (step > 1) {
    const remainder = atomic % step;
    const extra = remainder === 0 ? 0 : step - remainder;
    if (extra <= Math.floor(atomic / 100) && extra <= MaxExact - atomic) {
      return atomic + extra;
    }
    step /= 10;
  }
  return atomic;
}

function sendAtomic(funding: Funding, dew: number): number {
  const exact = packAtomic(dew, funding.rate);
  return exact >= funding.minimumAtomic ? cleanSendAtomic(exact) : exact;
}

function estimatedUnits(atomic: number, rate: Rate): number {
  return ceilProduct(atomic, rate.units, rate.atomic, false);
}

export function bitcoinIntent(funding: Funding, dew: number) {
  const atomic = sendAtomic(funding, dew);
  return {
    atomic,
    estimatedUnits: estimatedUnits(atomic, funding.rate),
    uri:
      "bitcoin:" +
      funding.address +
      (atomic >= funding.minimumAtomic
        ? "?amount=" + DewFormat(atomic, Satoshi) + "&label=Dew"
        : "")
  };
}

export type TopupIntent = {
  address: string;
  rate: Rate;
  confirmations: number;
  atomic: number;
  estimatedUnits: number;
  minimumDew: number;
  monero: string;
  trocador: string;
};

export function topupIntent(
  funding: Funding,
  dew: number,
  language: string,
  paymentAllowed: boolean,
  rounded = NextTopups
): TopupIntent | undefined {
  if (!paymentAllowed || !usesAlphabet(funding.address, lettersAndDigits, 95, 106)) {
    return undefined;
  }
  const exact = packAtomic(dew, funding.rate);
  const atomic = rounded ? sendAtomic(funding, dew) : exact;
  const minimumDew = otherCoinMinimum(funding.rate);
  const decimal = DewFormat(exact, Piconero);
  const address = funding.address;
  const locale = language === "de" || language === "es" ? language + "/" : "";
  const monero =
    "monero:" +
    address +
    (atomic >= funding.minimumAtomic
      ? "?tx_amount=" + DewFormat(atomic, Piconero) + "&tx_description=Dew"
      : "");
  const trocador =
    exact >= OtherCoinAtomic && minimumDew > 0 && dew >= minimumDew
      ? "https://trocador.app/" +
        locale +
        "anonpay/?ticker_to=xmr&network_to=Mainnet&address=" +
        address +
        "&amount=" +
        decimal +
        "&name=Dew&description=" +
        String(dew) +
        "%20Dew&simple_mode=True&remove_direct_pay=True&buttonbgcolor=2f9fc4&textcolor=ffffff"
      : "";
  return {
    address,
    rate: funding.rate,
    confirmations: funding.confirmations,
    atomic,
    estimatedUnits: estimatedUnits(atomic, funding.rate),
    minimumDew,
    monero,
    trocador
  };
}

export const PlayProducts = ["dew_10", "dew_100", "dew_500", "dew_1000", "dew_5000"];
export const PlayVerifyPath = "/api/v1/tokens/purchases/google/verify";

export function playPackSize(id: string): number {
  if (id === "dew_10") {
    return 10;
  }
  if (id === "dew_100") {
    return 100;
  }
  if (id === "dew_500") {
    return 500;
  }
  if (id === "dew_1000") {
    return 1000;
  }
  return id === "dew_5000" ? 5000 : 0;
}

export interface PlayOffer {
  id: string;
  price: string;
  micros: number;
  currency: string;
}

export function playOffers(state: unknown): PlayOffer[] {
  const products = fields(state).products,
    offers: PlayOffer[] = [];
  if (!Array.isArray(products)) {
    return offers;
  }
  const seen: { [key: string]: boolean } = {};
  for (let i = 0; i < products.length && i < 8; i++) {
    const row = fields(products[i]),
      id = text(row.id),
      price = text(row.price),
      currency = text(row.currency),
      micros = amount(row.micros);
    if (
      playPackSize(id) === 0 ||
      seen[id] ||
      price.length === 0 ||
      price.length >= 64 ||
      micros <= 0 ||
      !usesAlphabet(currency, "ABCDEFGHIJKLMNOPQRSTUVWXYZ", 3, 3)
    ) {
      continue;
    }
    seen[id] = true;
    offers.push({ id, price, micros, currency });
  }
  return offers;
}

export function playSavings(state: unknown, id: string): number {
  const size = playPackSize(id);
  const data = fields(state);
  if (size <= 10 || !Array.isArray(data.products)) {
    return 0;
  }
  const products = data.products as unknown[];
  let small = 0;
  let selected = 0;
  let smallCurrency = "";
  let selectedCurrency = "";
  for (let i = 0; i < products.length && i < 8; i++) {
    const product = fields(products[i]);
    if (product.id !== "dew_10" && product.id !== id) {
      continue;
    }
    const currency = text(product.currency);
    const price = text(product.price);
    const micros = amount(product.micros);
    if (
      !usesAlphabet(currency, "ABCDEFGHIJKLMNOPQRSTUVWXYZ", 3, 3) ||
      price.length === 0 ||
      price.length >= 64 ||
      micros <= 0
    ) {
      return 0;
    }
    if (product.id === "dew_10") {
      if (small > 0) {
        return 0;
      }
      small = micros;
      smallCurrency = currency;
    } else {
      if (selected > 0) {
        return 0;
      }
      selected = micros;
      selectedCurrency = currency;
    }
  }
  const reference = small * (size / 10);
  if (
    selected <= 0 ||
    selected >= reference ||
    smallCurrency !== selectedCurrency ||
    amount(reference * 100) < 0
  ) {
    return 0;
  }
  return Math.floor(((reference - selected) * 100) / reference);
}

export function playBest(state: unknown): string {
  let best = "";
  let most = 0;
  for (let i = 0; i < PlayProducts.length; i++) {
    const id = PlayProducts[i];
    const savings = playSavings(state, id);
    if (savings > most) {
      best = id;
      most = savings;
    }
  }
  return best;
}

export type PlayVerification = {
  app_id: string;
  package_name: string;
  product_id: string;
  purchase_token: string;
};

export function playVerification(state: unknown): PlayVerification | undefined {
  const data = fields(state);
  if (!Array.isArray(data.purchases)) {
    return undefined;
  }
  const purchases = data.purchases as unknown[];
  const purchase = fields(purchases[0]);
  const packageName = text(data.package);
  const product = text(purchase.product);
  const token = text(purchase.token);
  if (
    packageName.length === 0 ||
    playPackSize(product) === 0 ||
    !usesAlphabet(
      token,
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.-_",
      16,
      1023
    )
  ) {
    return undefined;
  }
  return {
    app_id: "entity",
    package_name: packageName,
    product_id: product,
    purchase_token: token
  };
}

export function playVerified(
  accepted: boolean,
  status: number,
  response: string
): boolean {
  return accepted || (status === 400 && response.indexOf("already consumed") >= 0);
}

export interface RankRow {
  id: string;
  name: string;
  value: number;
  icon: number;
  gameIcon: number;
  own: boolean;
}

function rankId(row: Fields): string {
  return text(row.user_id_hash) || text(row.id);
}

export function rankingRows(
  friends: unknown,
  ranking: unknown,
  owner: string,
  alias: string,
  ownValue: number,
  ownIcon: number,
  ownSkin: number
): RankRow[] | undefined {
  const people = fields(friends).friends,
    scores = fields(ranking).rows;
  if (!Array.isArray(people) || !Array.isArray(scores) || !accountID(owner)) {
    return undefined;
  }
  const friendsById: { [key: string]: Fields } = {};
  for (let i = 0; i < people.length && i < 512; i++) {
    const friend = fields(people[i]);
    friendsById[rankId(friend)] = friend;
  }
  const rows: RankRow[] = [],
    seen: { [key: string]: boolean } = {};
  const append = (item: unknown, value: number, own: boolean) => {
    const row = fields(item),
      id = rankId(row);
    if (id === "" || seen[id] || rows.length >= (own ? 512 : 511)) {
      return;
    }
    seen[id] = true;
    const friend = fields(friendsById[id]),
      handle = text(row.alias) || text(friend.alias) || text(friend.username),
      name = text(friend.display_name) || text(row.display_name) || text(friend.name),
      icon = amount(row.profile_icon) > 0 ? amount(row.profile_icon) : amount(friend.profile_icon),
      gameIcon = amount(row.game_icon);
    rows.push({
      id,
      name: name || (handle ? (handle.startsWith("@") ? handle : "@" + handle) : id.slice(0, 12)),
      value,
      icon: icon >= 0 && icon <= 142 ? icon : 0,
      gameIcon: gameIcon >= 1 && gameIcon <= 8 ? gameIcon : 0,
      own
    });
  };
  for (let i = 0; i < scores.length && i < 512; i++) {
    const row = fields(scores[i]);
    if (rankId(row) !== owner && amount(row.value) >= 0) {
      append(row, amount(row.value), false);
    }
  }
  for (let i = 0; i < people.length && i < 512; i++) {
    const row = fields(people[i]);
    if (rankId(row) !== owner) {
      append(row, 0, false);
    }
  }
  append(
    {
      id: owner,
      alias,
      profile_icon: ownIcon,
      game_icon: ownSkin >= 0 ? ownSkin + 1 : 0
    },
    Math.max(0, ownValue),
    true
  );
  // Preserve the original stable ordering for equal scores.
  for (let i = 1; i < rows.length; i++) {
    const current = rows[i];
    let at = i;
    while (at > 0 && rows[at - 1].value < current.value) {
      rows[at] = rows[at - 1];
      at--;
    }
    rows[at] = current;
  }
  return rows;
}
