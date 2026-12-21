import assert from "node:assert/strict";
import test from "node:test";
import { defineCollections, entityCollections, validEncryptedHierarchyCollection as valid } from "../profile/collections.ts";

// Node scope_test.go valid concrete scopes plus identity.go segment boundaries.
// Wildcard prefixes from scope_test.go are deliberately not concrete collections.
const cases = [
  ["account.v1.profile", true], ["friends.ukuvota.v9999.records", true],
  ["private.ukuvota.v1.records.one", true], ["\u2003public.ukuvota.v1.records\u2003", true],
  ["shared.App_:-.v10.A_:-0", true], ["\u0085private.entity.v1.profile\u0085", true],
  ["private." + "a".repeat(64) + ".v1." + "b".repeat(64), true],
  ["", false], ["inbe.habits", false], ["account.v0.profile", false],
  ["account.v1.profile.one", false], ["private.ukuvota.v10000.records", false],
  ["private.ukuvota.v1..records", false], ["private.ukuvota.records", false],
  ["private.ukuvota.v1.records*", false], ["private.ukuvota.v1.*", false],
  ["private.app.v01.records", false], ["private.app.v1.", false],
  ["private.app.v1.records.", false], ["private..v1.records", false],
  ["Private.app.v1.records", false], ["account.v1.", false],
  ["private." + "a".repeat(65) + ".v1.records", false],
  ["private.app.v1." + "b".repeat(65), false],
  ["private.app.v1.é", false], ["private.app.v1.bad/name", false],
  ["\ufeffprivate.app.v1.records", false], ["private.app.v1.re cords", false]
];
for (const [name, expected] of cases) {
  test("node collection grammar: " + JSON.stringify(name), () => assert.equal(valid(name), expected));
}
test("declarations reject invalid names and versions immediately", () => {
  const kind = { name: "records", schema: "s", keyId: "k", doc: "d" };
  for (const app of ["", "bad.app", "bad/app", "a".repeat(65)]) {
    assert.throws(() => defineCollections({ app, version: 1, kinds: [kind] }));
  }
  for (const version of [0, -1, 1.5, 10000, NaN, Infinity]) {
    assert.throws(() => defineCollections({ app: "app", version, kinds: [kind] }));
  }
  for (const name of ["", "bad/name", "records.", ".records", "a".repeat(65)]) {
    assert.throws(() => defineCollections({ app: "app", version: 1, kinds: [{ ...kind, name }] }));
  }
  assert.throws(() => defineCollections({ app: "app", version: 1, kinds: [kind, kind] }));
  const result = defineCollections({ app: "app", version: 1, kinds: [kind] });
  kind.name = "changed";
  assert.equal(result[0].name, "records");
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result[0]));
  assert.throws(() => { result[0].collection = "other"; });
  assert.throws(() => result.push(kind));
  assert.deepEqual(entityCollections.map(k => k.name), ["profile", "game-progress", "levels", "photos", "albums"]);
});
