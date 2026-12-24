import type { Status } from "ziran/rpc/reply";
import type { Page } from "ziran/sync/inbox";

export interface Upload {
  sequence: number;
  collection: string;
  id: string;
  updated_at: number;
  deleted_at: number;
  note_bytes: number;
  document: string;
}

export interface Request {
  since: number;
  cursor: string;
  complete: boolean;
  writes: Upload[];
}

export interface Exchange {
  request: () => Request;
  stage: (cursor: string, page: Page) => Status;
  finish: () => Status | "pending";
}

export interface AccountSyncStore {
  uploads: (limit: number) => { status: Status; writes: Upload[] };
  startSync: (upload?: boolean, limit?: number) => { status: Status; exchange: Exchange | undefined };
}
