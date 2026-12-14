import { records } from "ziran/mesh/records-http";
import type { RecordOperation, RecordOptions, RecordResult } from "ziran/mesh/records";

interface Download {
  key: string;
  operation: RecordOperation;
  readers: number;
}

const downloads: Download[] = [];

// Embedded stores request the same encrypted page. Only overlap read-only
// transactions. Each store still authenticates and stages its own records.
export function recordRequest(options: RecordOptions, readOnly: boolean): RecordOperation {
  if (!readOnly) return records(options);
  const key = JSON.stringify([options.origin, options.appId, options.account.accountId,
    options.account.clientId, options.device.keyId, options.device.publicKey, options.body]);
  let match: Download | undefined;
  for (let i = 0; i < downloads.length; i++) {
    if (downloads[i].key === key) { match = downloads[i]; break; }
  }
  if (match === undefined) {
    match = { key, operation: records(options), readers: 0 };
    downloads.push(match);
  }
  const page = match;
  page.readers++;
  let done: RecordResult | undefined;
  function finish(result: RecordResult): RecordResult {
    if (result.state !== "pending") {
      done = result;
      page.readers--;
      if (page.readers === 0) {
        downloads.splice(downloads.indexOf(page), 1);
        if (result.state === "cancelled") page.operation.cancel();
      }
    }
    return result;
  }
  return {
    poll: () => done ?? finish(page.operation.poll()),
    cancel: () => done ?? finish({state: "cancelled"})
  };
}
