import { native } from "ziran";
import { formatUtc } from "ziran/time/utc";
import { parseRfc3339 } from "ziran/time/rfc3339";
import type { RemoteWrite } from "ziran/sync/inbox";
import type { Upload } from "./inbe-store";

export type RecordScope = (collection: string, id: unknown) => boolean;
export type RecordOpener = (
  value: Record<string, unknown>
) => { ok: boolean; record: RemoteWrite | undefined } | undefined;

/** Seals a record that is not Inner Breeze's own; undefined leaves it to the caller. */
export type RecordSealer = (
  record: Upload
) => { ok: boolean; record: EncryptedRecord | undefined } | undefined;

export interface RecordPolicy {
  accepts: RecordScope;
  open?: RecordOpener;
  seal?: RecordSealer;
  freeNoteCollection?: string;
}

export const recordKeyId = "breathing-main-1";

export interface EncryptedRecord {
  collection: string;
  id: string;
  key_id: string;
  updated_at: string;
  schema_version: number;
  deleted_at?: number;
  nonce?: string;
  ciphertext?: string;
  content_hash?: string;
  free_bytes?: number;
}

export const recordKey: (accountSecret: number[]) => number[] | undefined =
  native("entity.inbeRecordKey");

const seal: (
  record: Upload,
  key: number[],
  nonce: number[],
  policy: RecordPolicy,
  format: (milliseconds: number) => string
) => EncryptedRecord | undefined = native("entity.inbeSealRecord");

const open: (
  key: number[],
  value: unknown,
  policy: RecordPolicy,
  parse: (text: string) => number
) => { ok: boolean; record: RemoteWrite | undefined } = native("entity.inbeOpenRecord");

export function sealRecord(
  record: Upload,
  key: number[],
  nonce: number[],
  policy: RecordPolicy
): EncryptedRecord | undefined {
  return seal(record, key, nonce, policy, formatUtc);
}

export function openRecord(
  key: number[],
  value: unknown,
  policy: RecordPolicy
): { ok: boolean; record: RemoteWrite | undefined } {
  return open(key, value, policy, parseRfc3339);
}
