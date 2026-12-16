import assert from "node:assert/strict";
import test from "node:test";
import {
  parseWaltCapabilities,
  parseWaltOrder,
  waltAmount,
  waltAtomic,
  waltBotURL,
  waltOrderMatches
} from "../profile/walt-funding-model.ts";

const account = "1".repeat(64);
const offer = {
  product_id: "dew_500",
  amount_atoms: "39000",
  token_units: "500000000"
};
const capabilities = {
  available: true,
  reason: "",
  currency: "BTC",
  handoff: "telegram_bot",
  requires_signed_intent: true,
  products: [offer]
};
const order = {
  ...offer,
  id: "a".repeat(64),
  account_id: account,
  app_id: "inbe",
  status: "awaiting_payer",
  currency: "BTC",
  expires_at: 1797443000,
  bot_url: "https://t.me/inlumi_bot?start=dew_" + "x".repeat(43)
};

test("Walt prices stay exact up to the server's signed integer limit", () => {
  for (const value of ["1", "39000", "9007199254740993", "9223372036854775807"]) {
    assert.equal(waltAtomic(value), true);
  }
  for (const value of [
    0,
    39000,
    "0",
    "01",
    "-1",
    "+1",
    "1.0",
    "1e8",
    "1 ",
    "9223372036854775808",
    "9".repeat(20)
  ]) {
    assert.equal(waltAtomic(value), false);
  }
  assert.equal(waltAmount("39000", 8), "0.00039");
  assert.equal(waltAmount("500000000", 6), "500");
  assert.equal(waltAmount("9007199254740993", 8), "90071992.54740993");
  assert.equal(waltAmount("1", 6), "0.000001");
  assert.equal(waltAmount("01", 8), "");
});

test("Walt capability offers reject ambiguous products and malformed money", () => {
  assert.deepEqual(parseWaltCapabilities(capabilities), capabilities);
  for (const change of [
    { available: "true" },
    { currency: "USDT" },
    { handoff: "website" },
    { requires_signed_intent: false },
    { products: [] },
    { products: [offer, offer] },
    { products: [{ ...offer, amount_atoms: 39000 }] },
    { products: [{ ...offer, token_units: "500.0" }] },
    { products: [{ ...offer, product_id: "../other" }] }
  ]) {
    assert.equal(parseWaltCapabilities({ ...capabilities, ...change }), undefined);
  }
  assert.equal(
    parseWaltCapabilities({
      ...capabilities,
      available: false,
      reason: "not_configured",
      products: []
    }).available,
    false
  );
});

test("only a regular Telegram bot start link is accepted", () => {
  assert.equal(waltBotURL(order.bot_url), true);
  for (const link of [
    "http://t.me/inlumi_bot?start=token",
    "https://t.me.evil/inlumi_bot?start=token",
    "https://t.me@evil/inlumi_bot?start=token",
    "https://t.me/inlumi_bot/other?start=token",
    "https://t.me/inlumi_bot?start=token&redirect=evil",
    "https://t.me/inlumi_bot?start=token#fragment",
    "https://t.me/inlumi_bot?start=%74oken",
    "https://t.me/walt?start=token",
    "https://t.me/inlumi_bot?start=",
    "https://t.me/inlumi_bot?start=" + "x".repeat(65),
    "https://pay.walt.io/wp?order=123",
    "javascript:alert(1)"
  ]) {
    assert.equal(waltBotURL(link), false, link);
  }
});

test("orders bind the account, app and immutable quote; handoff never proves credit", () => {
  const parsed = parseWaltOrder(order, account, "inbe");
  assert.ok(parsed);
  assert.equal(waltOrderMatches(parsed, offer), true);
  for (const field of ["product_id", "amount_atoms", "token_units"]) {
    assert.equal(waltOrderMatches({ ...parsed, [field]: "other" }, offer), false);
  }
  for (const change of [
    { account_id: "2".repeat(64) },
    { app_id: "other" },
    { currency: "USDT" },
    { id: "../other" },
    { status: "success" },
    { expires_at: 1.5 },
    { expires_at: 0 },
    { bot_url: "https://evil.test" },
    { receipt_id: "receipt" },
    { status: "credited" }
  ]) {
    assert.equal(parseWaltOrder({ ...order, ...change }, account, "inbe"), undefined);
  }
  assert.equal(
    parseWaltOrder({ ...order, status: "active", bot_url: "" }, account, "inbe")
      .receipt_id,
    ""
  );
  assert.equal(
    parseWaltOrder({ ...order, status: "paid", bot_url: "" }, account, "inbe"),
    undefined
  );
  assert.equal(
    parseWaltOrder(
      {
        ...order,
        status: "credited",
        receipt_id: "verified_receipt",
        bot_url: ""
      },
      account,
      "inbe"
    ).status,
    "credited"
  );
});
