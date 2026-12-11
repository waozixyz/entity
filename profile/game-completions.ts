import { parseJson } from "ziran";
import { sha256 } from "ziran/crypto/sha256";
import { isObject } from "ziran/json/json";
import type { DocumentStorage, DocumentWrite } from "ziran/storage/documents";

interface Queue {
  owner: string;
  entries: Record<string, string>;
  durable: Record<string, string>;
  removed: Record<string, boolean>;
  text: string;
  missing: boolean;
  writing?: DocumentWrite;
  snapshot: string;
}

const queues: { [owner: string]: Queue | undefined } = {};

function name(owner: string): string {
  return "game-completions." + (owner === "" ? "guest" : owner) + ".json";
}

function readEntries(text: string): Record<string, string> | undefined {
  const parsed = parseJson(text);
  if (!parsed.ok || !isObject(parsed.value)) {
    return undefined;
  }
  const result: Record<string, string> = {},
    keys = Object.keys(parsed.value);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i],
      value = parsed.value[key];
    if (typeof value !== "string" || sha256(value) !== key) {
      return undefined;
    }
    result[key] = value;
  }
  return result;
}

export function completionQueue(
  storage: DocumentStorage,
  owner: string
): Queue | undefined {
  if (!storage.ready()) {
    return undefined;
  }
  const previous = queues[owner];
  if (previous !== undefined) {
    return previous;
  }
  const read = storage.read(name(owner));
  if (!read.ok) {
    return undefined;
  }
  const entries = read.missing ? {} : readEntries(read.text);
  if (entries === undefined) {
    return undefined;
  }
  const queue: Queue = {
    owner,
    entries,
    durable: read.missing ? {} : (readEntries(read.text) as Record<string, string>),
    removed: {},
    text: read.text,
    missing: read.missing,
    snapshot: ""
  };
  queues[owner] = queue;
  return queue;
}

function save(storage: DocumentStorage, queue: Queue) {
  if (queue.writing !== undefined) {
    if (queue.writing.failed()) {
      queue.writing = undefined;
      return;
    }
    if (!queue.writing.done() && !queue.writing.conflict()) {
      return;
    }
    if (queue.writing.conflict()) {
      queue.writing = undefined;
      const read = storage.read(name(queue.owner));
      if (!read.ok) {
        return;
      }
      const remote = read.missing ? {} : readEntries(read.text);
      if (remote === undefined) {
        return;
      }
      const keys = Object.keys(remote);
      for (let i = 0; i < keys.length; i++) {
        if (!queue.removed[keys[i]]) {
          queue.entries[keys[i]] = remote[keys[i]];
        }
      }
      queue.text = read.text;
      queue.missing = read.missing;
      queue.durable = remote;
    } else {
      queue.text = queue.snapshot;
      queue.missing = false;
      queue.durable = readEntries(queue.snapshot) as Record<string, string>;
      queue.writing = undefined;
    }
  }
  const text = JSON.stringify(queue.entries);
  if (!queue.missing && text === queue.text) {
    return;
  }
  queue.snapshot = text;
  queue.writing = storage.writeIf(
    name(queue.owner),
    text,
    queue.missing ? { missing: true } : { text: queue.text }
  );
}

export function pumpCompletionQueues(storage: DocumentStorage) {
  const owners = Object.keys(queues);
  for (let i = 0; i < owners.length; i++) {
    const queue = queues[owners[i]];
    if (queue !== undefined) {
      save(storage, queue);
    }
  }
}

export function queuedCompletions(
  storage: DocumentStorage,
  owner: string
): { id: string; body: string }[] {
  const queue = completionQueue(storage, owner),
    result: { id: string; body: string }[] = [];
  if (queue === undefined) {
    return result;
  }
  const ids = Object.keys(queue.durable);
  for (let i = 0; i < ids.length; i++) {
    if (!queue.removed[ids[i]]) {
      result.push({ id: ids[i], body: queue.durable[ids[i]] });
    }
  }
  return result;
}

export function acknowledgeCompletion(
  storage: DocumentStorage,
  owner: string,
  id: string
) {
  const queue = completionQueue(storage, owner);
  if (queue === undefined) {
    return;
  }
  queue.removed[id] = true;
  const kept: Record<string, string> = {},
    ids = Object.keys(queue.entries);
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] !== id) {
      kept[ids[i]] = queue.entries[ids[i]];
    }
  }
  queue.entries = kept;
  save(storage, queue);
}

function integer(value: unknown, min: number, max: number): boolean {
  return (
    typeof value === "number" &&
    Math.floor(value) === value &&
    value >= min &&
    value <= max
  );
}

function chars(
  value: unknown,
  alphabet: string,
  min: number,
  max: number
): value is string {
  if (typeof value !== "string" || value.length < min || value.length > max) {
    return false;
  }
  for (let i = 0; i < value.length; i++) {
    if (!alphabet.includes(value[i])) {
      return false;
    }
  }
  return true;
}

export function submitCompletion(
  storage: DocumentStorage,
  owner: string,
  request: string
): string {
  const parsed = parseJson(request);
  if (!parsed.ok || !isObject(parsed.value)) {
    return '{"status":"rejected"}';
  }
  const value = parsed.value;
  if (value.expected_owner !== owner) {
    return '{"status":"owner-changed"}';
  }
  if (
    value.operation !== "put" ||
    (value.game !== "shovey.classic" && value.game !== "shovey.island") ||
    !integer(value.level, 1, 4096) ||
    !integer(value.moves, 0, 1000000000) ||
    !chars(value.map_hash, "0123456789abcdef", 64, 64) ||
    typeof value.actions !== "string" ||
    value.actions.length > 65536 ||
    typeof value.trace !== "string" ||
    value.trace.length > 786432 ||
    typeof value.evidence_complete !== "boolean"
  ) {
    return '{"status":"rejected"}';
  }
  const body = JSON.stringify({
    game: value.game,
    level: value.level,
    map_hash: value.map_hash,
    moves: value.moves,
    actions: value.actions,
    trace: value.trace,
    evidence_complete: value.evidence_complete
  });
  const queue = completionQueue(storage, owner);
  if (queue === undefined) {
    return '{"status":"unavailable"}';
  }
  const id = sha256(body);
  if (!queue.removed[id]) {
    queue.entries[id] = body;
  }
  save(storage, queue);
  return JSON.stringify({
    status: queue.removed[id] || queue.durable[id] === body ? "done" : "pending",
    id
  });
}
