import { native } from "ziran";

export const entityKeyBytes = 32;
export const entityRecordKeyId = "entity-v1";
export const entityKindMaximum = 48;
export const entityHashHexBytes = 64;
export const entityRecordApp = "entity";
export const entityRecordSchemaMaximum = 128;
export const entityRecordIdMaximum = 128;
export const entityRecordNonceBytes = 24;
export const entityChunkBytes = 8388608;
export const entityChunkMaximum = 1000000;
export const entityRecordTextMaximum = 262144;
export const entityRecordPlainMaximum = 146432;

export interface EntityRecordMetadata {
  account_id: string;
  kind: string;
  id: string;
  schema: string;
}

export interface OpenedEntityRecord {
  schema: string;
  plaintext: number[];
}

export const entityKindValid: (kind: string) => boolean =
  native("entity.entityKindValid");

export const entityRecordKey: (
  privateKey: number[],
  kind: string
) => number[] | undefined = native("entity.entityRecordKey");

export const entityBlobKey: (
  privateKey: number[],
  kind: string,
  hash: string
) => number[] | undefined = native("entity.entityBlobKey");

export const entityChunkKey: (
  privateKey: number[],
  kind: string,
  hash: string,
  index: number
) => number[] | undefined = native("entity.entityChunkKey");

export const sealEntityChunk: (
  privateKey: number[],
  kind: string,
  hash: string,
  index: number,
  plaintext: number[]
) => number[] | undefined = native("entity.sealEntityChunk");

export type FileSealing =
  | { state: "pending" }
  | { state: "failed" }
  | { state: "sealed"; address: string; size: number };

/** Seals a file of at most one chunk into another file, away from the program's own
 * thread. Call the answer until it is no longer pending. It fails when a file can't be
 * read or written or its content doesn't have this hash. With an index the file is that
 * chunk of longer content with this hash, and the caller checks the whole content. */
export const sealEntityFile: (
  privateKey: number[],
  kind: string,
  hash: string,
  source: string,
  target: string,
  index?: number
) => (() => FileSealing) | undefined = native("entity.sealEntityFile");

export const openEntityChunk: (
  privateKey: number[],
  kind: string,
  hash: string,
  index: number,
  sealed: number[]
) => number[] | undefined = native("entity.openEntityChunk");

export const entityRecordMetadataValid: (metadata: EntityRecordMetadata) => boolean =
  native("entity.entityRecordMetadataValid");

export const entityRecordCollection: (kind: string) => string | undefined = native(
  "entity.entityRecordCollection"
);

export const entityRecordKind: (collection: string) => string | undefined = native(
  "entity.entityRecordKind"
);

export const entityRecordNonceText: (nonce: number[]) => string | undefined = native(
  "entity.entityRecordNonceText"
);

export const sealEntityRecord: (
  privateKey: number[],
  metadata: EntityRecordMetadata,
  plaintext: number[],
  nonce: number[]
) => string | undefined = native("entity.sealEntityRecord");

export const entityRecordEnvelope: (text: string) => number[] | undefined = native(
  "entity.entityRecordEnvelope"
);

export const openEntityRecord: (
  privateKey: number[],
  metadata: EntityRecordMetadata,
  envelope: string,
  maximumPlaintext: number
) => OpenedEntityRecord | undefined = native("entity.openEntityRecord");
