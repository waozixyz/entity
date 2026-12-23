import { parseJson } from "ziran";
import { sha256 } from "ziran/crypto/sha256";
import { isObject } from "ziran/json/json";
import type { DocumentStorage, DocumentWrite } from "ziran/storage/documents";
import {
  gameNameValid,
  gameProgressLimit,
  gameRevision,
  mergeDocument
} from "./game-progress";

export const gameBestKind = "game-best";
// The record lives beside the progress record in the game-progress collection.
// Older versions skip a schema they do not know and leave the record alone.
export const gameBestSchema = "entity.game-best.v1";

/** The fewest moves per level. A key is "level.board"; a changed map is another board. */
export interface GameBest {
  game: string;
  best: { [key: string]: number };
  updated_at: number;
}

let storage: DocumentStorage | undefined;
const games: string[] = [];
const writes: { [key: string]: DocumentWrite | undefined } = {};

export function bestRecordId(game: string): string {
  return gameNameValid(game) ? sha256("waozi.game-best.v1:" + game).slice(0, 32) : "";
}

function integer(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    value >= minimum &&
    value <= maximum &&
    Math.floor(value) === value
  );
}

// Level and board of a key in its only spelling, so equal keys are equal texts.
function keyParts(key: string): number[] | undefined {
  const dot = key.indexOf(".");
  const level = Number(key.slice(0, dot)),
    board = Number(key.slice(dot + 1));
  return dot > 0 &&
    integer(level, 1, gameProgressLimit) &&
    integer(board, 0, 4294967295) &&
    level + "." + board === key
    ? [level, board]
    : undefined;
}

export function readBestDocument(text: string): GameBest | undefined {
  const parsed = parseJson(text);
  if (!parsed.ok || !isObject(parsed.value)) {
    return undefined;
  }
  const value = parsed.value;
  if (
    typeof value.game !== "string" ||
    !gameNameValid(value.game) ||
    !isObject(value.best) ||
    (value.updated_at !== undefined &&
      !integer(value.updated_at, 0, Number.MAX_SAFE_INTEGER))
  ) {
    return undefined;
  }
  const keys = Object.keys(value.best);
  if (keys.length > gameProgressLimit) {
    return undefined;
  }
  const best: { [key: string]: number } = {};
  for (const key of keys) {
    const moves = value.best[key];
    if (keyParts(key) === undefined || !integer(moves, 1, 2147483647)) {
      return undefined;
    }
    best[key] = moves;
  }
  return {
    game: value.game,
    best,
    updated_at: (value.updated_at as number | undefined) ?? 0
  };
}

export function bestDocument(value: GameBest): string {
  const keys = Object.keys(value.best).map((key) => keyParts(key) as number[]);
  keys.sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  const best = keys.map((key) => {
    const name = key[0] + "." + key[1];
    return '"' + name + '":' + value.best[name];
  });
  return (
    '{"game":"' +
    value.game +
    '","best":{' +
    best.join(",") +
    '},"updated_at":' +
    value.updated_at +
    "}"
  );
}

function contains(value: GameBest, other: GameBest): boolean {
  return Object.keys(other.best).every(
    (key) => value.best[key] !== undefined && value.best[key] <= other.best[key]
  );
}

/** The fewest moves of both. A result with too many levels is refused. */
export function mergeBest(left: GameBest, right: GameBest): GameBest | undefined {
  if (left.game !== right.game) {
    return undefined;
  }
  const best = { ...left.best };
  for (const key of Object.keys(right.best)) {
    const moves = best[key];
    if (moves === undefined || right.best[key] < moves) {
      best[key] = right.best[key];
    }
  }
  if (Object.keys(best).length > gameProgressLimit) {
    return undefined;
  }
  // Nodes keep the newer record. A record that adds something to the newer one, or to
  // one of the same time, must be newer still.
  const time = Math.max(left.updated_at, right.updated_at);
  const known =
    (left.updated_at < time || contains(left, right)) &&
    (right.updated_at < time || contains(right, left));
  return { game: left.game, best, updated_at: known ? time : time + 1 };
}

export function connectGameBest(value: DocumentStorage): void {
  storage = value;
}

/** The games whose best moves this device has looked at. */
export function gameBestNames(): string[] {
  return games;
}

function remember(game: string): void {
  if (games.indexOf(game) < 0) {
    games.push(game);
  }
}

function recordName(owner: string, game: string): string {
  return (
    "game-best." +
    (owner === "" ? "guest" : "account." + owner) +
    "." +
    bestRecordId(game) +
    ".json"
  );
}

export function readGameBest(owner: string, game: string): GameBest | undefined {
  if (storage === undefined || !gameNameValid(game)) {
    return undefined;
  }
  remember(game);
  const read = storage.read(recordName(owner, game));
  if (!read.ok) {
    return undefined;
  }
  if (read.missing) {
    return { game, best: {}, updated_at: 0 };
  }
  const value = readBestDocument(read.text);
  return value !== undefined && value.game === game ? value : undefined;
}

/** Undefined when the saved record cannot take the news; it then stays as it is. */
export function mergeGameBest(
  owner: string,
  incoming: GameBest
): DocumentWrite | undefined {
  const saved = readGameBest(owner, incoming.game);
  if (
    storage === undefined ||
    saved === undefined ||
    mergeBest(saved, incoming) === undefined
  ) {
    return undefined;
  }
  return mergeDocument<GameBest>(storage, {
    name: recordName(owner, incoming.game),
    empty: { game: incoming.game, best: {}, updated_at: 0 },
    read: readBestDocument,
    text: bestDocument,
    merge: (value) => mergeBest(value, incoming)
  });
}

/**
 * {"operation":"get","kind":"game-best","game":…} and
 * {"operation":"put","kind":"game-best","schema":"entity.game-best.v1","document":…}.
 */
export function gameBestService(
  owner: string | undefined,
  value: Record<string, unknown>
): string {
  if (storage === undefined || !storage.ready() || owner === undefined) {
    return '{"status":"unavailable"}';
  }
  function answer(game: string): string {
    const document = readGameBest(owner as string, game);
    return document === undefined
      ? '{"status":"failed"}'
      : '{"status":"done","document":' +
          bestDocument(document) +
          ',"revision":' +
          gameRevision() +
          "}";
  }
  if (
    value.operation === "get" &&
    typeof value.game === "string" &&
    gameNameValid(value.game)
  ) {
    return answer(value.game);
  }
  const document =
    value.operation === "put" && value.schema === gameBestSchema
      ? readBestDocument(JSON.stringify(value.document))
      : undefined;
  if (document === undefined) {
    return '{"status":"rejected"}';
  }
  const key = recordName(owner, document.game);
  const writing = writes[key];
  if (writing !== undefined) {
    if (!writing.done() && !writing.failed()) {
      return '{"status":"pending"}';
    }
    writes[key] = undefined;
    if (writing.failed()) {
      return '{"status":"failed"}';
    }
  }
  const saved = readGameBest(owner, document.game);
  if (saved === undefined) {
    return '{"status":"failed"}';
  }
  if (contains(saved, document)) {
    return answer(document.game);
  }
  const change = mergeGameBest(owner, { ...document, updated_at: Date.now() });
  if (change === undefined) {
    return '{"status":"rejected"}';
  }
  writes[key] = change;
  return change.done() ? answer(document.game) : '{"status":"pending"}';
}
