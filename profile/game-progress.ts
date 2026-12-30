import { parseJson } from "ziran";
import { sha256 } from "ziran/crypto/sha256";
import { isObject } from "ziran/json/json";
import type { DocumentStorage, DocumentWrite } from "ziran/storage/documents";

export const gameProgressKind = "game-progress";
export const gameProgressSchema = "entity.game-progress.v1";
export const gameProgressLimit = 4096;

export interface GameProgress {
  game: string;
  unlocked: number;
  completed: string;
  updated_at: number;
}

let storage: DocumentStorage | undefined;
const games: string[] = [];
const writes: {
  [key: string]: { value: GameProgress; write: DocumentWrite } | undefined;
} = {};
let revision = 0;

export function gameNameValid(name: string): boolean {
  if (name.length < 1 || name.length > 96) {
    return false;
  }
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-";
  for (let i = 0; i < name.length; i++) {
    if (alphabet.indexOf(name[i]) < 0) {
      return false;
    }
  }
  return true;
}

export function gameProgressId(game: string): string {
  return gameNameValid(game)
    ? sha256("waozi.game-progress.v1:" + game).slice(0, 32)
    : "";
}

function integer(value: unknown, maximum: number): boolean {
  return (
    typeof value === "number" &&
    value >= 0 &&
    value <= maximum &&
    Math.floor(value) === value
  );
}

export function readGameDocument(text: string): GameProgress | undefined {
  const parsed = parseJson(text);
  if (!parsed.ok || !isObject(parsed.value)) {
    return undefined;
  }
  const value = parsed.value;
  if (
    typeof value.game !== "string" ||
    !gameNameValid(value.game) ||
    !integer(value.unlocked, gameProgressLimit) ||
    value.unlocked === 0 ||
    typeof value.completed !== "string" ||
    value.completed.length > gameProgressLimit ||
    (value.updated_at !== undefined && !integer(value.updated_at, 9007199254740991))
  ) {
    return undefined;
  }
  for (let i = 0; i < value.completed.length; i++) {
    if (value.completed[i] !== "0" && value.completed[i] !== "1") {
      return undefined;
    }
  }
  return {
    game: value.game,
    unlocked: value.unlocked as number,
    completed: value.completed,
    updated_at: (value.updated_at as number | undefined) ?? 0
  };
}

export function unionGameProgress(
  left: GameProgress,
  right: GameProgress
): GameProgress | undefined {
  if (left.game !== right.game) {
    return undefined;
  }
  let completed = "";
  for (let i = 0; i < Math.max(left.completed.length, right.completed.length); i++) {
    completed += left.completed[i] === "1" || right.completed[i] === "1" ? "1" : "0";
  }
  return {
    game: left.game,
    unlocked: Math.max(left.unlocked, right.unlocked),
    completed,
    updated_at: Math.max(left.updated_at, right.updated_at)
  };
}

export function gameDocument(value: GameProgress): string {
  return JSON.stringify({
    game: value.game,
    unlocked: value.unlocked,
    completed: value.completed,
    updated_at: value.updated_at
  });
}

export function connectGameProgress(value: DocumentStorage): void {
  storage = value;
}

export function gameProgressNames(): string[] {
  return games;
}

function remember(game: string): void {
  for (let index = 0; index < games.length; index++) {
    if (games[index] === game) {
      return;
    }
  }
  games.push(game);
}

function recordName(owner: string, game: string): string {
  return (
    "game-progress." +
    (owner === "" ? "guest" : "account." + owner) +
    "." +
    gameProgressId(game) +
    ".json"
  );
}

export function readGameProgress(
  owner: string,
  game: string
): GameProgress | undefined {
  const source = storage;
  if (source === undefined || !gameNameValid(game)) {
    return undefined;
  }
  remember(game);
  const read = source.read(recordName(owner, game));
  if (!read.ok) {
    return undefined;
  }
  if (read.missing) {
    return { game, unlocked: 1, completed: "", updated_at: 0 };
  }
  const value = readGameDocument(read.text);
  return value !== undefined && value.game === game ? value : undefined;
}

/** Merges into one saved document, or writes nothing. */
export interface DocumentMerge<T> {
  name: string;
  /** What a missing document stands for. */
  empty: T;
  read: (text: string) => T | undefined;
  text: (value: T) => string;
  /** The saved value with the news, or undefined when they do not fit together. */
  merge: (saved: T) => T | undefined;
}

// Retry a durable compare-and-write after conflicts, always merging into the
// newest snapshot. An accepted write is never a durable acknowledgement.
export function mergeDocument<T>(
  source: DocumentStorage,
  document: DocumentMerge<T>
): DocumentWrite {
  let pending: DocumentWrite | undefined;
  let settled = false,
    failed = false;
  function done(): boolean {
    if (settled || failed) {
      return settled;
    }
    if (pending !== undefined) {
      if (pending.failed()) {
        failed = true;
        return false;
      }
      if (!pending.done() && !pending.conflict()) {
        return false;
      }
      pending = undefined;
    }
    const read = source.read(document.name);
    if (!read.ok) {
      failed = true;
      return false;
    }
    const previous = read.missing ? document.empty : document.read(read.text);
    if (previous === undefined) {
      failed = true;
      return false;
    }
    const merged = document.merge(previous);
    if (merged === undefined) {
      failed = true;
      return false;
    }
    const text = document.text(merged);
    if (!read.missing && text === document.text(previous)) {
      settled = true;
      revision++;
      return true;
    }
    pending = source.writeIf(
      document.name,
      text,
      read.missing ? { missing: true } : { text: read.text }
    );
    if (pending === undefined) {
      failed = true;
    }
    return false;
  }
  return { done, failed: () => failed, conflict: () => false };
}

export function gameRevision(): number {
  return revision;
}

export function mergeGameProgress(
  owner: string,
  incoming: GameProgress
): DocumentWrite | undefined {
  if (storage === undefined || !gameNameValid(incoming.game)) {
    return undefined;
  }
  remember(incoming.game);
  return mergeDocument<GameProgress>(storage, {
    name: recordName(owner, incoming.game),
    empty: { game: incoming.game, unlocked: 1, completed: "", updated_at: 0 },
    read: readGameDocument,
    text: gameDocument,
    merge: (saved) => unionGameProgress(saved, incoming)
  });
}

export function gameProgressService(
  owner: string | undefined,
  synced: () => boolean,
  value: unknown,
  account?: () => { temporary: boolean; join: string }
): string {
  const source = storage;
  if (source === undefined || !source.ready() || owner === undefined) {
    return '{"status":"unavailable"}';
  }
  if (!isObject(value)) {
    return '{"status":"rejected"}';
  }
  if (value.operation === "status") {
    const sync = owner === "" ? "local" : synced() ? "synced" : "syncing",
      selected = account === undefined ? { temporary: false, join: "" } : account();
    return JSON.stringify(
      selected.join === ""
        ? {
            status: "done",
            game_progress: "account-v1",
            account: owner,
            sync,
            revision,
            temporary: selected.temporary
          }
        : {
            status: "done",
            game_progress: "account-v1",
            account: owner,
            sync,
            revision,
            temporary: selected.temporary,
            join: selected.join
          }
    );
  }
  if (value.kind !== gameProgressKind) {
    return '{"status":"rejected"}';
  }
  if (
    value.operation === "get" &&
    typeof value.game === "string" &&
    gameNameValid(value.game)
  ) {
    remember(value.game);
    const read = source.read(recordName(owner, value.game));
    if (read.ok && read.missing) {
      return '{"status":"missing"}';
    }
    const document = read.ok ? readGameDocument(read.text) : undefined;
    return document === undefined || document.game !== value.game
      ? '{"status":"failed"}'
      : JSON.stringify({ status: "done", document, revision });
  }
  if (value.operation !== "put" || value.schema !== gameProgressSchema) {
    return '{"status":"rejected"}';
  }
  const document = readGameDocument(JSON.stringify(value.document));
  if (document === undefined) {
    return '{"status":"rejected"}';
  }
  const key = recordName(owner, document.game);
  let writing = writes[key];
  if (writing !== undefined) {
    if (writing.write.failed()) {
      writes[key] = undefined;
      return '{"status":"failed"}';
    }
    if (!writing.write.done()) {
      return '{"status":"pending"}';
    }
    writes[key] = undefined;
    const combined = unionGameProgress(writing.value, document) as GameProgress;
    if (gameDocument(combined) === gameDocument(writing.value)) {
      return JSON.stringify({
        status: "done",
        document: readGameProgress(owner, document.game),
        revision
      });
    }
  }
  document.updated_at = Math.max(document.updated_at, Date.now());
  const change = mergeGameProgress(owner, document);
  if (change === undefined) {
    return '{"status":"failed"}';
  }
  writes[key] = { value: document, write: change };
  return change.done()
    ? JSON.stringify({
        status: "done",
        document: readGameProgress(owner, document.game),
        revision
      })
    : '{"status":"pending"}';
}
