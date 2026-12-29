import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";

const source = stripTypeScriptTypes(
  await readFile(new URL("../profile/game-completions.ts", import.meta.url), "utf8")
).replace(/^import[\s\S]*?from\s+"[^"]+";\s*/gm, "").replace(/\bexport /g, "");
const owner = "1".repeat(64);
const digest = body => createHash("sha256").update(body).digest("hex");
function fixture() {
  let file, pending, writes = 0, serializations = 0, hashes = 0;
  const api = new Function("parseJson", "isObject", "sha256", "JSON", source +
    "; return { submitCompletion, pumpCompletionQueues, queuedCompletions, acknowledgeCompletion };")(
    text => ({ ok: true, value: JSON.parse(text) }),
    value => value !== null && typeof value === "object" && !Array.isArray(value),
    body => { hashes++; return digest(body); },
    { stringify(value) { serializations++; return JSON.stringify(value); } }
  );
  const storage = {
    ready: () => true,
    read: () => ({ ok: true, missing: file === undefined, text: file ?? "" }),
    writeIf(name, text, expected) {
      writes++;
      const write = { state: "pending", text, expected };
      pending = write;
      return {
        failed: () => write.state === "failed", done: () => write.state === "done",
        conflict: () => write.state === "conflict"
      };
    }
  };
  return {
    list: () => api.queuedCompletions(storage, owner),
    pump: () => api.pumpCompletionQueues(storage),
    ack: id => api.acknowledgeCompletion(storage, owner, id),
    submit: level => JSON.parse(api.submitCompletion(storage, owner, JSON.stringify({
      operation: "put", expected_owner: owner, game: "shovey.classic", level,
      map_hash: "a".repeat(64), moves: 2, actions: "22", trace: "0001", evidence_complete: true
    }))),
    counts: () => ({ writes, serializations, hashes }),
    external: text => { file = text; },
    finish(state = "done") {
      assert.equal(pending.state, "pending");
      if (state === "done") {
        assert.deepEqual(pending.expected, file === undefined ? { missing: true } : { text: file });
        file = pending.text;
      }
      pending.state = state;
      api.pumpCompletionQueues(storage);
    }
  };
}

test("empty and durable queues do no idle writes, serialization or hashing", () => {
  const f = fixture();
  assert.deepEqual(f.list(), []);
  for (let i = 0; i < 120; i++) f.pump();
  console.log("120 empty ticks", f.counts());
  assert.deepEqual(f.counts(), { writes: 0, serializations: 0, hashes: 0 });
});

test("unchanged durable proofs are reused until a write completes", () => {
  const f = fixture();
  const win = f.submit(1);
  assert.equal(win.status, "pending");
  assert.deepEqual(f.list(), []);
  f.finish();
  const list = f.list(), before = f.counts();
  assert.equal(list[0].id, win.id);
  for (let i = 0; i < 120; i++) { f.pump(); f.list(); }
  console.log("120 durable ticks, serializations", f.counts().serializations - before.serializations);
  assert.equal(f.list(), list);
  assert.deepEqual(f.counts(), before);
  assert.equal(f.submit(1).status, "done");
  assert.equal(f.counts().writes, 1);
});

test("failed writes, concurrent additions and conflicting acknowledgements preserve only outstanding wins", () => {
  const f = fixture();
  const first = f.submit(1), next = f.submit(2);
  f.finish();
  assert.deepEqual(f.list().map(entry => entry.id), [first.id]);
  f.finish("failed");
  f.pump();
  f.finish();
  assert.deepEqual(f.list().map(entry => entry.id), [first.id, next.id]);
  const rows = Object.fromEntries(f.list().map(entry => [entry.id, entry.body]));
  f.ack(first.id);
  assert.deepEqual(f.list().map(entry => entry.id), [next.id]);
  const extra = JSON.stringify({ level: 3 });
  rows[digest(extra)] = extra;
  f.external(JSON.stringify(rows));
  f.finish("conflict");
  f.finish();
  assert.deepEqual(f.list().map(entry => entry.id), [next.id, digest(extra)]);
});
