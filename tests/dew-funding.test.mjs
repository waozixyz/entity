// Run with: node --experimental-strip-types --test tests/dew-funding.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import {
  bitcoinIntent,
  cleanSendAtomic,
  dewAtLeast,
  packAtomic,
  parseBitcoinFunding,
  parseFunding,
  topupIntent
} from "../profile/game-panels-model.ts";

const owner = "1".repeat(64);
// Public receiving address from the BIP 84 test vectors; never used for payment.
const bitcoin = "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu";
const monero =
  "83r6YnuwnsVXNvHmurMFYf3Urufw54rKic1Ka5ysgSv5Wvp1UrCi5UnB2vfQnxmmTp1W2JYqk452QAgqV83SpqK8D7xy7gd";
const response = {
  account_id: owner,
  asset_id: "waozi:token",
  network: "mainnet",
  address: bitcoin,
  rate: { btc_atomic_units: 35291, token_units: 918734500 },
  confirmations_required: 3,
  minimum_atomic_amount: 546
};
const maximum = 9007199254740991n;
const ceiling = (value, by) => (value + by - 1n) / by;
const safe = (value) => (value > maximum ? -1 : Number(value));

test("funding stays bound to its account, mainnet and currency", () => {
  assert.ok(parseBitcoinFunding(response, owner));
  for (const changed of [
    { account_id: "2".repeat(64) },
    { asset_id: "other" },
    { network: "testnet" },
    { address: "tb1q" + bitcoin.slice(4) },
    { address: "lightning:lnbc123" },
    { rate: { btc_atomic_units: 0, token_units: 1 } },
    { rate: { xmr_atomic_units: 1000000000000, token_units: 10000000000 } },
    { rate: { btc_atomic_units: Number.MAX_SAFE_INTEGER + 1, token_units: 1 } },
    { confirmations_required: 0 },
    { minimum_atomic_amount: 0 }
  ]) {
    assert.equal(parseBitcoinFunding({ ...response, ...changed }, owner), undefined);
  }
  assert.equal(parseFunding(response, owner), undefined);
});

test("Bitcoin send estimates stay consistent and allow an unspecified receiving amount", () => {
  const funding = parseBitcoinFunding(response, owner);
  assert.equal(
    bitcoinIntent(funding, 500).uri,
    "bitcoin:" + bitcoin + "?amount=0.000193&label=Dew"
  );
  for (const dew of [0, 1]) {
    assert.equal(bitcoinIntent(funding, dew).uri, "bitcoin:" + bitcoin);
  }
  for (const dew of [1, 10, 500, 1000, 9999999]) {
    assert.equal(
      packAtomic(dew, funding.rate),
      Number(ceiling(BigInt(dew) * 1000000n * 35291n, 918734500n))
    );
  }
  assert.equal(packAtomic(500, { atomic: 100000000, units: 2833659144651 }), 17646);
  for (const dew of [-1, 0, 0.5, 10000000, Number.NaN]) {
    assert.equal(packAtomic(dew, funding.rate), -1);
  }
});

test("clean optional send amounts round upward within 1% using the fewest digits", () => {
  assert.equal(cleanSendAtomic(36769), 37000);
  assert.equal(cleanSendAtomic(19207), 19300);
  assert.equal(cleanSendAtomic(10001), 10100);
  assert.equal(cleanSendAtomic(10000), 10000);
  assert.equal(cleanSendAtomic(999), 1000);
  assert.equal(cleanSendAtomic(99), 99);
  assert.equal(cleanSendAtomic(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
  for (const value of [-1, 0, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(cleanSendAtomic(value), -1);
  }
  for (let digits = 1; digits <= 15; digits++) {
    for (const coefficient of [10001, 12345, 36769, 99101, 99999]) {
      const atomic = Math.floor(coefficient * 10 ** (digits - 5));
      if (!Number.isSafeInteger(atomic) || atomic <= 0) continue;
      let step = 1n;
      const exact = BigInt(atomic);
      while (exact / step >= 100n) step *= 10n;
      let expected = exact;
      while (step > 1n) {
        const rounded = ceiling(exact, step) * step;
        if (rounded <= maximum && (rounded - exact) * 100n <= exact) {
          expected = rounded;
          break;
        }
        step /= 10n;
      }
      assert.equal(cleanSendAtomic(atomic), Number(expected));
    }
  }
  const funding = parseBitcoinFunding(response, owner);
  const intent = bitcoinIntent(funding, 500);
  assert.equal(intent.atomic, 19300);
  assert.equal(intent.estimatedUnits, Number(19300n * 918734500n / 35291n));
  assert.equal(bitcoinIntent({ ...funding, minimumAtomic: 19300 }, 500).uri, "bitcoin:" + bitcoin);
});

test("quote and minimum arithmetic matches exact references without unsafe products", () => {
  let seed = 123456789;
  function random(limit) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed % limit;
  }
  function integer() {
    return (
      Number(
        (BigInt(random(4294967296)) * 4294967296n + BigInt(random(4294967296))) %
          maximum
      ) + 1
    );
  }
  for (let i = 0; i < 2000; i++) {
    const dew = 1 + random(9999999);
    const rate =
      i < 1000
        ? { atomic: 1 + random(1000000000), units: 1 + random(1000000000) }
        : { atomic: integer(), units: integer() };
    const numerator = BigInt(dew) * 1000000n * BigInt(rate.atomic);
    assert.equal(packAtomic(dew, rate), safe(ceiling(numerator, BigInt(rate.units))));
    const atomic = i < 1000 ? 1 + random(1000000000) : integer();
    const product = BigInt(atomic) * BigInt(rate.units);
    const units = ceiling(product, BigInt(rate.atomic));
    const expected = units > maximum ? -1 : Number(ceiling(units, 1000000n));
    assert.equal(dewAtLeast(atomic, rate), expected);
  }
});

test("Monero receiving and the separate generic exchange route retain their units", () => {
  const funding = parseFunding(
    {
      ...response,
      address: monero,
      rate: { xmr_atomic_units: 1000000000000, token_units: 10000000000 },
      minimum_atomic_amount: 1
    },
    owner
  );
  assert.ok(funding);
  assert.equal(topupIntent(funding, 500, "en", true).atomic, 50000000000);
  assert.equal(topupIntent(funding, 0, "en", true).monero, "monero:" + monero);
  const exchange = new URL(topupIntent(funding, 500, "en", true).trocador);
  assert.equal(exchange.searchParams.get("ticker_to"), "xmr");
  assert.equal(exchange.searchParams.get("ticker_from"), null);
  assert.equal(exchange.searchParams.get("address"), monero);
  const uneven = { ...funding, rate: { atomic: 1000000000000, units: 1234567890 } };
  // The released window asks for the exact amount, the next one for a rounded one.
  const released = topupIntent(uneven, 500, "en", true, false);
  assert.equal(released.atomic, 405000003686);
  assert.equal(
    released.monero,
    "monero:" + monero + "?tx_amount=0.405000003686&tx_description=Dew"
  );
  const intent = topupIntent(uneven, 500, "en", true, true);
  assert.equal(intent.atomic, 406000000000);
  assert.equal(intent.monero, "monero:" + monero + "?tx_amount=0.406&tx_description=Dew");
  // The separate exchange order keeps its exact promised Dew quote.
  assert.equal(new URL(intent.trocador).searchParams.get("amount"), "0.405000003686");
});
