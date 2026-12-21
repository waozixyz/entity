// Released encrypted record formats; callers explicitly choose a version and
// supply the content key and a fresh nonce. Importing this module binds no host.
import { native } from "ziran";

export interface RecordMetadata {
  account_id: string;
  app_id: string;
  collection: string;
  id: string;
  schema: string;
}

export interface RecordHeader extends RecordMetadata {
  key_id: string;
}

export interface RecordIdentity {
  account_id: string;
  app_id: string;
  collection: string;
  id: string;
}

export interface OpenedRecord {
  key_id: string;
  schema: string;
  nonce: number[];
  plaintext: number[];
}

export const recordPlainMaximum = 8388608;

export const recordAAD: (value: RecordMetadata) => string | undefined =
  native("entity.recordAAD");
export const sealRecordV1: (
  header: RecordHeader,
  key: number[],
  nonce: number[],
  plaintext: number[]
) => string | undefined = native("entity.sealRecordV1");
export const openRecordV1: (
  metadata: RecordMetadata,
  key: number[],
  encoded: string
) => OpenedRecord | undefined = native("entity.openRecordV1");
export const sealRecordV2: (
  header: RecordHeader,
  key: number[],
  nonce: number[],
  plaintext: number[]
) => string | undefined = native("entity.sealRecordV2");
export const openRecordV2: (
  owner: RecordIdentity,
  key: number[],
  encoded: string,
  maximumPlaintext: number
) => OpenedRecord | undefined = native("entity.openRecordV2");
