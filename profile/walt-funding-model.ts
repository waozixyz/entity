// Merchant quotes remain decimal strings across the native client boundary.
// Never round a payable quote or infer settlement from a Telegram handoff.
export interface WaltProduct {
  product_id: string;
  amount_atoms: string;
  token_units: string;
}

export interface WaltCapabilities {
  available: boolean;
  reason: string;
  currency: string;
  handoff: string;
  requires_signed_intent: boolean;
  products: WaltProduct[];
}

export interface WaltOrder extends WaltProduct {
  id: string;
  account_id: string;
  app_id: string;
  status: string;
  currency: string;
  expires_at: number;
  bot_url: string;
  receipt_id: string;
}

function row(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function waltIdentifier(value: string, maximum = 64): boolean {
  if (value.length < 1 || value.length > maximum) {
    return false;
  }
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";
  for (let index = 0; index < value.length; index++) {
    if (alphabet.indexOf(value[index]) < 0) {
      return false;
    }
  }
  return true;
}

export function waltAtomic(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 19 ||
    value[0] === "0"
  ) {
    return false;
  }
  for (let index = 0; index < value.length; index++) {
    if ("0123456789".indexOf(value[index]) < 0) {
      return false;
    }
  }
  return value.length < 19 || value <= "9223372036854775807";
}

function product(value: unknown): WaltProduct | undefined {
  const item = row(value);
  if (
    !waltIdentifier(text(item.product_id)) ||
    !waltAtomic(item.amount_atoms) ||
    !waltAtomic(item.token_units)
  ) {
    return undefined;
  }
  return {
    product_id: item.product_id as string,
    amount_atoms: item.amount_atoms,
    token_units: item.token_units
  };
}

export function parseWaltCapabilities(value: unknown): WaltCapabilities | undefined {
  const item = row(value);
  if (
    typeof item.available !== "boolean" ||
    item.currency !== "BTC" ||
    item.handoff !== "telegram_bot" ||
    item.requires_signed_intent !== true ||
    !Array.isArray(item.products) ||
    item.products.length > 32
  ) {
    return undefined;
  }
  const products: WaltProduct[] = [];
  for (let index = 0; index < item.products.length; index++) {
    const offer = product(item.products[index]);
    if (
      offer === undefined ||
      products.some((prior) => prior.product_id === offer.product_id)
    ) {
      return undefined;
    }
    products.push(offer);
  }
  if (item.available && products.length === 0) {
    return undefined;
  }
  return {
    available: item.available,
    reason: text(item.reason),
    currency: "BTC",
    handoff: "telegram_bot",
    requires_signed_intent: true,
    products
  };
}

// Only a regular Telegram bot start link may leave this sheet. Provider pay
// links belong inside the registered bot dialog and never enter native UI.
export function waltBotURL(value: string): boolean {
  const prefix = "https://t.me/";
  if (!value.startsWith(prefix)) {
    return false;
  }
  const split = value.indexOf("?start=", prefix.length);
  if (split < 0) {
    return false;
  }
  const bot = value.slice(prefix.length, split);
  const token = value.slice(split + 7);
  return (
    bot === "inlumi_bot" &&
    token.startsWith("dew_") &&
    token.length === 47 &&
    waltIdentifier(token)
  );
}

export function parseWaltOrder(
  value: unknown,
  account: string,
  app: string
): WaltOrder | undefined {
  const item = row(value);
  const offer = product(value);
  const status = text(item.status);
  const allowed = [
    "awaiting_payer",
    "creating",
    "active",
    "expired",
    "cancelled",
    "credited"
  ];
  const bot = text(item.bot_url);
  const receipt = text(item.receipt_id);
  const id = text(item.id);
  let idValid = id.length === 64;
  for (let index = 0; index < id.length; index++) {
    if ("0123456789abcdef".indexOf(id[index]) < 0) {
      idValid = false;
    }
  }
  if (
    offer === undefined ||
    item.account_id !== account ||
    item.app_id !== app ||
    item.currency !== "BTC" ||
    !idValid ||
    allowed.indexOf(status) < 0 ||
    typeof item.expires_at !== "number" ||
    !Number.isSafeInteger(item.expires_at) ||
    item.expires_at <= 0 ||
    (bot !== "" && (status !== "awaiting_payer" || !waltBotURL(bot))) ||
    (status === "credited" ? !waltIdentifier(receipt, 128) : receipt !== "")
  ) {
    return undefined;
  }
  return {
    ...offer,
    id: item.id as string,
    account_id: account,
    app_id: app,
    status,
    currency: "BTC",
    expires_at: item.expires_at,
    bot_url: bot,
    receipt_id: receipt
  };
}

export function waltOrderMatches(order: WaltOrder, offer: WaltProduct): boolean {
  return (
    order.product_id === offer.product_id &&
    order.amount_atoms === offer.amount_atoms &&
    order.token_units === offer.token_units
  );
}

export function waltAmount(atomic: string, decimals: number): string {
  if (!waltAtomic(atomic) || (decimals !== 6 && decimals !== 8)) {
    return "";
  }
  let digits = atomic;
  while (digits.length <= decimals) {
    digits = "0" + digits;
  }
  let fraction = digits.slice(digits.length - decimals);
  while (fraction.endsWith("0")) {
    fraction = fraction.slice(0, -1);
  }
  return (
    digits.slice(0, digits.length - decimals) + (fraction === "" ? "" : "." + fraction)
  );
}
