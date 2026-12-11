import { parseJson } from "ziran";
import { cancel, poll, start } from "ziran/http/text";
import type { Request, Result } from "ziran/http/text";
import { isObject } from "ziran/json/json";
import { sessionValid } from "ziran/mesh/session";
import { encodeUtf8 } from "ziran/text/utf8";

import type { ProfileSyncDeps, ProfileSyncScope } from "./sync";

interface Transport {
  start: (request: Request) => Result;
  poll: (id: number) => Result;
  cancel: (id: number) => Result;
}
interface Job {
  request: number;
  method: "GET" | "POST" | "DELETE";
  path: string;
  body: string;
  id: number;
  answer: string;
}
let deps: ProfileSyncDeps | undefined, scope: ProfileSyncScope | undefined;
let wire: Transport = { start, poll, cancel },
  key = "",
  jobs: Job[] = [],
  sequence = 1;
export function connectLevelPublications(
  value: ProfileSyncDeps,
  transport?: Transport
): void {
  deps = value;
  wire = transport === undefined ? { start, poll, cancel } : transport;
}
function rejected(error: string): string {
  return JSON.stringify({ status: "rejected", error });
}
function chars(
  value: unknown,
  alphabet: string,
  low: number,
  high: number
): value is string {
  if (typeof value !== "string" || value.length < low || value.length > high)
    return false;
  for (let i = 0; i < value.length; i++)
    if (alphabet.indexOf(value[i]) < 0) return false;
  return true;
}
function accept(job: Job, result: Result): void {
  if (result.state === "started") {
    job.id = result.id;
    return;
  }
  if (result.state === "pending") return;
  job.id = 0;
  let error = "offline";
  if (result.state === "done") {
    if (result.status === 401) {
      if (deps !== undefined) deps.session.value = undefined;
      error = "signed-out";
    } else if (result.status === 400) error = "invalid";
    else if (result.status === 403) error = "forbidden";
    else if (result.status === 404) error = "not-found";
    else if (result.status === 413) error = "too-large";
    else if (result.status === 429) error = "busy";
    if (result.status === 200) {
      const parsed = parseJson(result.body);
      if (parsed.ok && isObject(parsed.value) && parsed.value.status === undefined) {
        const body = parsed.value;
        body.status = "done";
        job.answer = JSON.stringify(body);
        return;
      }
      error = "invalid";
    }
  }
  job.answer = JSON.stringify({ status: "failed", error });
}
export function pumpLevelPublications(selected: ProfileSyncScope | undefined): boolean {
  const identity =
    selected === undefined ? "" : selected.owner + "\n" + selected.origin;
  if (identity !== key || (selected !== undefined && !selected.current())) {
    for (let i = 0; i < jobs.length; i++) if (jobs[i].id > 0) wire.cancel(jobs[i].id);
    jobs = [];
    key = identity;
  }
  scope = selected;
  const d = deps,
    s = scope;
  if (d === undefined || s === undefined || !s.current()) return false;
  const session = d.session.value,
    client = d.client();
  const valid =
    client.state === "ready" &&
    session !== undefined &&
    session.accountId === s.owner &&
    session.origin === s.origin &&
    session.clientId === client.id &&
    sessionValid(session.value, d.now());
  let changed = false;
  for (let i = 0; i < jobs.length; i++) {
    if (!s.current()) {
      for (let j = 0; j < jobs.length; j++) if (jobs[j].id > 0) wire.cancel(jobs[j].id);
      jobs = [];
      scope = undefined;
      key = "";
      return true;
    }
    const job = jobs[i];
    if (job.answer !== "") continue;
    if (job.id > 0) accept(job, wire.poll(job.id));
    else if (valid && session !== undefined)
      accept(
        job,
        wire.start({
          method: job.method,
          url: s.origin + job.path,
          body: job.body,
          headers: [
            { name: "Authorization", value: "Bearer " + session.value.token },
            { name: "Content-Type", value: "application/json" }
          ],
          timeout: 20000,
          maxBytes: 524288
        })
      );
    changed = true;
  }
  return changed;
}
export function levelPublications(text: string): string {
  const parsed = parseJson(text);
  if (!parsed.ok || !isObject(parsed.value)) return rejected("invalid");
  const v = parsed.value;
  if (scope === undefined || !scope.current()) return rejected("signed-out");
  if (v.operation === "status") {
    for (let i = 0; i < jobs.length; i++)
      if (jobs[i].request === v.request)
        return jobs[i].answer === ""
          ? JSON.stringify({ status: "pending", request: jobs[i].request })
          : jobs[i].answer;
    return rejected("missing");
  }
  const letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
    ids = letters + "-_";
  let method: "GET" | "POST" | "DELETE" = "GET",
    path = "/api/v1/publications",
    body = "";
  if (v.operation === "find") {
    if (v.format !== undefined && !chars(v.format, letters + ".-", 1, 64))
      return rejected("invalid");
    if (v.query !== undefined && !chars(v.query, ids + "@", 0, 80))
      return rejected("invalid");
    let separator = "?";
    if (v.format !== undefined) {
      path += separator + "format=" + v.format;
      separator = "&";
    }
    if (typeof v.query === "string" && v.query !== "")
      path += separator + "author=" + v.query;
  } else if (v.operation === "fetch" || v.operation === "unpublish") {
    if (!chars(v.id, ids, 1, 64)) return rejected("invalid");
    path += "/" + v.id;
    if (v.operation === "unpublish") method = "DELETE";
  } else if (v.operation === "publish") {
    if (
      !chars(v.format, letters + ".-", 1, 64) ||
      typeof v.title !== "string" ||
      v.title === "" ||
      encodeUtf8(v.title).length > 80 ||
      !isObject(v.document) ||
      (v.visibility !== "private" &&
        v.visibility !== "friends" &&
        v.visibility !== "public") ||
      (v.id !== undefined && !chars(v.id, ids, 1, 64))
    )
      return rejected("invalid");
    const data: Record<string, unknown> = {
      format: v.format,
      title: v.title,
      visibility: v.visibility,
      document: v.document
    };
    if (v.id !== undefined) data.id = v.id;
    body = JSON.stringify(data);
    if (encodeUtf8(body).length > 262144) return rejected("too-large");
    method = "POST";
  } else return rejected("invalid");
  if (jobs.length >= 16) {
    let terminal = -1;
    for (let i = 0; i < jobs.length; i++)
      if (jobs[i].answer !== "" && terminal < 0) terminal = i;
    if (terminal < 0) return rejected("busy");
    const retained: Job[] = [];
    for (let i = 0; i < jobs.length; i++) if (i !== terminal) retained.push(jobs[i]);
    jobs = retained;
  }
  const request = sequence++;
  jobs.push({ request, method, path, body, id: 0, answer: "" });
  return JSON.stringify({ status: "pending", request });
}
