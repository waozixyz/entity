import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";

const source = stripTypeScriptTypes(
  await readFile(new URL("../profile/game-progress.ts", import.meta.url), "utf8")
)
  .replace(/^import[\s\S]*?from\s+"[^"]+";\s*/gm, "")
  .replace(/\bexport /g, "");

function service(files) {
  const reads = [];
  const hosts = {
    parseJson: (raw) => {
      try {
        return { ok: true, value: JSON.parse(raw) };
      } catch {
        return { ok: false };
      }
    },
    isObject: (v) => v !== null && typeof v === "object" && !Array.isArray(v),
    sha256: (text) => text.length.toString(16).padStart(64, "0")
  };
  const api = new Function(
    ...Object.keys(hosts),
    source + "; return { connectGameProgress, gameProgressNames, gameProgressService };"
  )(...Object.values(hosts));
  api.connectGameProgress({
    ready: () => true,
    read: (name) => {
      reads.push(name);
      const text = files(name);
      return text === null
        ? { ok: false, missing: false, text: "" }
        : { ok: true, missing: text === undefined, text: text ?? "" };
    }
  });
  return { ...api, reads };
}

const saved = { game: "shovey", unlocked: 3, completed: "11", updated_at: 7 };
const get = { operation: "get", kind: "game-progress", game: "shovey" };
const idle = () => assert.fail("the sync state was read");

function ask(api, value, synced = idle) {
  return JSON.parse(api.gameProgressService("", synced, value));
}

test("a record is read once and never asks for the sync state", () => {
  const api = service(() => JSON.stringify(saved));
  const reply = ask(api, get);
  assert.equal(reply.status, "done");
  assert.deepEqual(reply.document, saved);
  assert.equal(api.reads.length, 1);
  assert.deepEqual(api.gameProgressNames(), ["shovey"]);
});

test("missing, unreadable, damaged and foreign records keep their answers", () => {
  const cases = [
    [undefined, "missing"],
    [null, "failed"],
    ["{", "failed"],
    [JSON.stringify({ ...saved, game: "other" }), "failed"]
  ];
  for (const [text, status] of cases) {
    const api = service(() => text);
    assert.equal(ask(api, get).status, status);
  }
});

test("requests that are not objects are rejected", () => {
  const api = service(() => undefined);
  assert.equal(ask(api, undefined).status, "rejected");
  assert.equal(ask(api, "status").status, "rejected");
});

test("the status asks for the sync state", () => {
  const api = service(() => undefined);
  const reply = (synced) =>
    JSON.parse(api.gameProgressService("a", () => synced, { operation: "status" })).sync;
  assert.equal(reply(true), "synced");
  assert.equal(reply(false), "syncing");
});
