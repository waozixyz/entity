import { parseJson, randomId } from "ziran";
import { isObject } from "ziran/json/json";
import type { DocumentStorage, DocumentWrite } from "ziran/storage/documents";
import { encodeUtf8 } from "ziran/text/utf8";

export const levelRecordKind = "levels",
  levelRecordSchema = "entity.levels.v1";
export interface LevelEntry {
  id: string;
  schema: string;
  changed: number;
  deleted: boolean;
}
export interface LevelRecord extends LevelEntry {
  document: string;
}
interface Catalog {
  version: number;
  revision: number;
  entries: LevelEntry[];
  pending?: LevelRecord;
}
interface Job {
  owner: string;
  value?: LevelRecord;
  pending?: DocumentWrite;
  failed: boolean;
  done: boolean;
}
let storage: DocumentStorage | undefined;
let jobs: Job[] = [];
interface RecordRequest {
  id: number;
  owner: string;
  job: Job;
}
let requests: RecordRequest[] = [],
  nextRequest = 1;
export function levelRecordId(value: unknown): value is string {
  if (typeof value !== "string" || value.length !== 32) return false;
  for (let i = 0; i < value.length; i++)
    if ("0123456789abcdef".indexOf(value[i]) < 0) return false;
  return true;
}
let validOwner = "";
function ownerValid(value: string): boolean {
  if (value === validOwner || value === "") return true;
  if (
    value.length !== 64 ||
    !levelRecordId(value.slice(0, 32)) ||
    !levelRecordId(value.slice(32))
  )
    return false;
  validOwner = value;
  return true;
}
function name(owner: string): string {
  return "level-records." + (owner === "" ? "local" : owner) + ".json";
}
function recordName(owner: string, id: string): string {
  return "level-record." + (owner === "" ? "local" : owner) + "." + id + ".json";
}
function entry(value: unknown): value is LevelEntry {
  return (
    isObject(value) &&
    levelRecordId(value.id) &&
    value.schema === levelRecordSchema &&
    typeof value.changed === "number" &&
    value.changed > 0 &&
    value.changed <= 9007199254740991 &&
    Math.floor(value.changed) === value.changed &&
    typeof value.deleted === "boolean"
  );
}
export function validLevelRecord(value: unknown): value is LevelRecord {
  if (
    !entry(value) ||
    !isObject(value) ||
    typeof value.document !== "string" ||
    encodeUtf8(value.document).length > 143360
  )
    return false;
  const parsed = parseJson(value.document);
  return value.deleted || (parsed.ok && isObject(parsed.value));
}
function catalog(text: string): Catalog | undefined {
  const parsed = parseJson(text);
  if (!parsed.ok || !isObject(parsed.value)) return undefined;
  const v = parsed.value;
  if (
    v.version !== 1 ||
    typeof v.revision !== "number" ||
    !Array.isArray(v.entries) ||
    v.entries.length > 4096 ||
    (v.pending !== undefined && !validLevelRecord(v.pending))
  )
    return undefined;
  const ids: { [id: string]: boolean } = {};
  for (let i = 0; i < v.entries.length; i++) {
    const row = v.entries[i];
    if (!entry(row) || ids[row.id]) return undefined;
    ids[row.id] = true;
  }
  return v as unknown as Catalog;
}
function read(owner: string): Catalog | undefined {
  if (storage === undefined || !ownerValid(owner)) return undefined;
  const value = storage.read(name(owner));
  return !value.ok
    ? undefined
    : value.missing
      ? { version: 1, revision: 0, entries: [] }
      : catalog(value.text);
}
function find(value: Catalog, id: string): number {
  for (let i = 0; i < value.entries.length; i++)
    if (value.entries[i].id === id) return i;
  return -1;
}
function active(owner: string): Job | undefined {
  for (let i = 0; i < jobs.length; i++)
    if (jobs[i].owner === owner && !jobs[i].done && !jobs[i].failed) return jobs[i];
  return undefined;
}
function enqueue(owner: string, value?: LevelRecord): Job {
  const result: Job = { owner, value, failed: false, done: false };
  jobs.push(result);
  return result;
}
// The index journals the exact payload before its file changes. A restart
// repeats the writes; only the durable final index commit acknowledges a save.
function drive(job: Job): void {
  if (job.done || job.failed || active(job.owner) !== job || storage === undefined)
    return;
  if (!storage.ready()) {
    if (storage.failed()) job.failed = true;
    return;
  }
  if (job.pending !== undefined) {
    if (job.pending.failed()) {
      job.failed = true;
      return;
    }
    if (!job.pending.done() && !job.pending.conflict()) return;
    job.pending = undefined;
  }
  const source = storage,
    saved = source.read(name(job.owner));
  const index = !saved.ok
    ? undefined
    : saved.missing
      ? ({ version: 1, revision: 0, entries: [] } as Catalog)
      : catalog(saved.text);
  if (index === undefined) {
    job.failed = true;
    return;
  }
  const version = saved.missing ? { missing: true } : { text: saved.text };
  if (index.pending !== undefined) {
    const target = index.pending,
      path = recordName(job.owner, target.id),
      payload = JSON.stringify(target),
      previous = source.read(path);
    if (!previous.ok) {
      job.failed = true;
      return;
    }
    if (previous.missing || previous.text !== payload) {
      job.pending = source.writeIf(
        path,
        payload,
        previous.missing ? { missing: true } : { text: previous.text }
      );
    } else {
      const at = find(index, target.id),
        meta: LevelEntry = {
          id: target.id,
          schema: target.schema,
          changed: target.changed,
          deleted: target.deleted
        };
      if (at < 0) index.entries.push(meta);
      else index.entries[at] = meta;
      index.revision++;
      index.pending = undefined;
      job.pending = source.writeIf(name(job.owner), JSON.stringify(index), version);
    }
    if (job.pending === undefined) job.failed = true;
    return;
  }
  const value = job.value;
  if (value === undefined) {
    job.done = true;
    return;
  }
  const at = find(index, value.id);
  if (at >= 0 && index.entries[at].changed >= value.changed) {
    job.done = true;
    return;
  }
  if (at < 0 && index.entries.length >= 4096) {
    job.failed = true;
    return;
  }
  index.pending = value;
  job.pending = source.writeIf(name(job.owner), JSON.stringify(index), version);
  if (job.pending === undefined) job.failed = true;
}
export function connectLevelRecords(value: DocumentStorage): void {
  storage = value;
  jobs = [];
  requests = [];
  adoptionWrite = undefined;
  adoptionCopy = undefined;
}
export function pumpLevelRecords(owner: string): boolean {
  const index = read(owner);
  if (index !== undefined && index.pending !== undefined && active(owner) === undefined)
    enqueue(owner);
  const job = active(owner);
  if (job !== undefined) drive(job);
  const pending: Job[] = [];
  for (let i = 0; i < jobs.length; i++)
    if (!jobs[i].done && !jobs[i].failed) pending.push(jobs[i]);
  jobs = pending;
  return job !== undefined;
}
export function levelRecordEntries(owner: string): LevelEntry[] {
  pumpLevelRecords(owner);
  const index = read(owner);
  return index === undefined || index.pending !== undefined ? [] : index.entries;
}
export function readLevelRecord(owner: string, id: string): LevelRecord | undefined {
  const index = read(owner),
    source = storage;
  if (
    index === undefined ||
    source === undefined ||
    (index.pending !== undefined && index.pending.id === id)
  )
    return undefined;
  const at = find(index, id);
  if (at < 0) return undefined;
  const value = source.read(recordName(owner, id)),
    parsed = value.ok && !value.missing ? parseJson(value.text) : undefined;
  return parsed !== undefined &&
    parsed.ok &&
    validLevelRecord(parsed.value) &&
    parsed.value.id === id &&
    parsed.value.changed === index.entries[at].changed
    ? parsed.value
    : undefined;
}
export function mergeLevelRecord(
  owner: string,
  value: LevelRecord
): DocumentWrite | undefined {
  if (storage === undefined || !ownerValid(owner) || !validLevelRecord(value))
    return undefined;
  const job = enqueue(owner, value);
  return {
    done: () => {
      pumpLevelRecords(owner);
      return job.done;
    },
    failed: () => job.failed,
    conflict: () => false
  };
}
function rejected(error: string): string {
  return JSON.stringify({ status: "rejected", error });
}
function result(job: Job, id: number): string {
  drive(job);
  return job.failed
    ? rejected("storage")
    : job.done
      ? JSON.stringify({
          status: "done",
          id: job.value?.id,
          updated_at: Math.floor((job.value?.changed ?? 0) / 1000)
        })
      : JSON.stringify({ status: "pending", request: id });
}
export function levelRecordsService(
  owner: string | undefined,
  synced: boolean,
  text: string
): string {
  if (owner === undefined) return rejected("unavailable");
  pumpLevelRecords(owner);
  const parsed = parseJson(text);
  if (!parsed.ok || !isObject(parsed.value)) return rejected("invalid");
  const v = parsed.value;
  if (v.operation === "new") return JSON.stringify({ status: "done", id: randomId() });
  if (v.operation === "status" && typeof v.request === "number") {
    for (let i = 0; i < requests.length; i++)
      if (requests[i].id === v.request && requests[i].owner === owner)
        return result(requests[i].job, requests[i].id);
    return rejected("missing");
  }
  const index = read(owner);
  if (index === undefined) return rejected("storage");
  if (v.operation === "status")
    return JSON.stringify({
      status: "done",
      account: owner === "" ? "local" : owner,
      sync: owner === "" ? "local" : synced ? "synced" : "pending",
      revision: index.revision,
      pending: active(owner) === undefined ? 0 : 1
    });
  if (v.kind !== levelRecordKind) return rejected("kind");
  if (index.pending !== undefined) return '{"status":"busy"}';
  if (v.operation === "list") {
    const records: Record<string, unknown>[] = [];
    for (let i = 0; i < index.entries.length; i++) {
      const meta = index.entries[i];
      if (meta.deleted) continue;
      const value = readLevelRecord(owner, meta.id);
      if (value === undefined) return rejected("storage");
      const document = parseJson(value.document);
      if (!document.ok || !isObject(document.value)) return rejected("storage");
      const row: Record<string, unknown> = {
        id: meta.id,
        schema: meta.schema,
        updated_at: Math.floor(meta.changed / 1000)
      };
      if (Array.isArray(v.fields))
        for (let field = 0; field < v.fields.length; field++) {
          const key = v.fields[field];
          if (
            typeof key === "string" &&
            key !== "id" &&
            key !== "schema" &&
            key !== "updated_at"
          )
            row[key] = document.value[key];
        }
      records.push(row);
    }
    return JSON.stringify({
      status: "done",
      account: owner === "" ? "local" : owner,
      records
    });
  }
  if (v.operation === "get" && levelRecordId(v.id)) {
    const at = find(index, v.id);
    if (at < 0 || index.entries[at].deleted) return '{"status":"missing"}';
    const value = readLevelRecord(owner, v.id);
    return value === undefined
      ? rejected("storage")
      : '{"status":"done","id":' +
          JSON.stringify(value.id) +
          ',"schema":' +
          JSON.stringify(value.schema) +
          ',"updated_at":' +
          Math.floor(value.changed / 1000) +
          ',"document":' +
          value.document +
          "}";
  }
  if (v.operation !== "put" && v.operation !== "delete") return rejected("invalid");
  if (active(owner) !== undefined) return '{"status":"busy"}';
  const id = v.id === undefined && v.operation === "put" ? randomId() : v.id;
  if (
    !levelRecordId(id) ||
    (v.operation === "put" && (v.schema !== levelRecordSchema || !isObject(v.document)))
  )
    return rejected("invalid");
  const at = find(index, id),
    changed = Math.max(Date.now(), at < 0 ? 1 : index.entries[at].changed + 1);
  let document = "{}";
  if (v.operation === "put") {
    const body = v.document as Record<string, unknown>;
    body.updated_at = Math.floor(changed / 1000);
    document = JSON.stringify(body);
  }
  if (encodeUtf8(document).length > 143360) return rejected("too-large");
  const job = enqueue(owner, {
    id,
    schema: levelRecordSchema,
    document,
    changed,
    deleted: v.operation === "delete"
  });
  const request = nextRequest++;
  if (requests.length >= 64) {
    const retained: RecordRequest[] = [];
    for (let i = 1; i < requests.length; i++) retained.push(requests[i]);
    requests = retained;
  }
  requests.push({ id: request, owner, job });
  return result(job, request);
}

interface Adoption {
  owner: string;
  records: { id: string; changed: number }[];
}
let adoptionWrite: DocumentWrite | undefined, adoptionCopy: DocumentWrite | undefined;
const adoptionName = "level-records-adoption.json";
// The last batch that belongs to another account.
let othersText = "",
  othersOwner = "";
// Reserve a guest batch for the first connected owner before copying it.
// Retrying a partial batch cannot adopt those records into a different account.
export function pumpLevelAdoption(owner: string): boolean {
  const source = storage;
  if (source === undefined || owner === "" || !ownerValid(owner) || !source.ready())
    return false;
  if (adoptionWrite !== undefined) {
    if (adoptionWrite.failed()) return true;
    if (!adoptionWrite.done() && !adoptionWrite.conflict()) return true;
    adoptionWrite = undefined;
  }
  if (adoptionCopy !== undefined) {
    if (adoptionCopy.failed()) return true;
    if (!adoptionCopy.done()) return true;
    adoptionCopy = undefined;
  }
  const saved = source.read(adoptionName);
  if (!saved.ok) return true;
  if (!saved.missing && saved.text === othersText && owner !== othersOwner) return false;
  let batch: Adoption;
  if (saved.missing) {
    const entries = levelRecordEntries("");
    const records: { id: string; changed: number }[] = [];
    for (let i = 0; i < entries.length; i++)
      if (!entries[i].deleted)
        records.push({ id: entries[i].id, changed: entries[i].changed });
    if (records.length === 0) return false;
    adoptionWrite = source.writeIf(adoptionName, JSON.stringify({ owner, records }), {
      missing: true
    });
    return true;
  }
  const parsed = parseJson(saved.text);
  if (
    !parsed.ok ||
    !isObject(parsed.value) ||
    typeof parsed.value.owner !== "string" ||
    !ownerValid(parsed.value.owner) ||
    !Array.isArray(parsed.value.records) ||
    parsed.value.records.length > 4096
  )
    return true;
  batch = parsed.value as unknown as Adoption;
  if (batch.owner !== owner) {
    othersText = saved.text;
    othersOwner = batch.owner;
    return false;
  }
  for (let i = 0; i < batch.records.length; i++) {
    const item = batch.records[i];
    if (!levelRecordId(item.id) || typeof item.changed !== "number") return true;
    const guest = readLevelRecord("", item.id);
    if (guest === undefined || guest.deleted || guest.changed !== item.changed)
      continue;
    const target = readLevelRecord(owner, item.id);
    if (target === undefined) {
      adoptionCopy = mergeLevelRecord(owner, guest);
      return true;
    }
    adoptionCopy = mergeLevelRecord("", {
      id: guest.id,
      schema: guest.schema,
      changed: guest.changed + 1,
      deleted: true,
      document: "{}"
    });
    return true;
  }
  adoptionWrite = source.removeIf(adoptionName, { text: saved.text });
  return true;
}
