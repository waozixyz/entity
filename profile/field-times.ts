import { nodeOrigin } from "ziran/mesh/origin";
import type { Profile } from "./model";

// The two original group clocks stay on the wire for version-one readers.
// Positions in `added` follow the live nodes. Removals name an origin so a
// delayed snapshot cannot bring back a server that was explicitly removed.
interface Removal { origin: string; at: number }
export interface FieldTimes {
  name: number;
  intention: number;
  preferred: number;
  added: number[];
  removed: Removal[];
}
const historyLimit = 8;
function time(n: number, group: number) {
  return Number.isSafeInteger(n) && n >= 0 && n <= group;
}
export function validTimes(value: unknown, identity: number, nodes: string[], group: number): value is FieldTimes {
  if (!value || typeof value !== "object") return false;
  const fields = value as FieldTimes;
  if (!time(fields.name, identity) || !time(fields.intention, identity) ||
      !time(fields.preferred, group) || !Array.isArray(fields.added) ||
      fields.added.length !== nodes.length || !fields.added.every((at) => time(at, group)) ||
      !Array.isArray(fields.removed) || fields.removed.length > historyLimit) return false;
  const known = new Set(nodes);
  for (const row of fields.removed) {
    if (!row || typeof row.origin !== "string" || nodeOrigin(row.origin) !== row.origin ||
        !time(row.at, group) || known.has(row.origin)) return false;
    known.add(row.origin);
  }
  return true;
}
export function fieldTimes(value: Profile): FieldTimes {
  const times = value.field_times;
  if (times) return { ...times, added: times.added.slice(), removed: times.removed.map((r) => ({ ...r })) };
  return {
    name: value.identity_changed, intention: value.identity_changed,
    preferred: value.nodes_changed, added: value.nodes.map(() => value.nodes_changed), removed: []
  };
}
function latest(rows: Removal[]) {
  return rows.sort((a, b) => b.at - a.at || (a.origin < b.origin ? -1 : a.origin > b.origin ? 1 : 0))
    .slice(0, historyLimit);
}
export function stampFields(before: Profile, after: Profile, at: number) {
  const fields = fieldTimes(before);
  if (before.name !== after.name) fields.name = at;
  if (before.intention !== after.intention) fields.intention = at;
  if (before.nodes[before.preferred] !== after.nodes[after.preferred]) fields.preferred = at;
  fields.added = after.nodes.map((origin) => {
    const index = before.nodes.indexOf(origin);
    return index < 0 ? at : fields.added[index];
  });
  const removed = fields.removed.filter((row) => !after.nodes.includes(row.origin));
  for (const origin of before.nodes) {
    if (!after.nodes.includes(origin)) removed.push({ origin, at });
  }
  fields.removed = latest(removed);
  after.field_times = fields;
}

export function joinNodes(current: Profile, local: FieldTimes, nodes: string[], preferred: number,
                          incoming: FieldTimes, limit: number) {
  const removed = new Map<string, number>();
  for (const row of [...local.removed, ...incoming.removed]) {
    removed.set(row.origin, Math.max(removed.get(row.origin) ?? 0, row.at));
  }
  const live = new Map<string, number>();
  function include(origins: string[], times: number[]) {
    origins.forEach((origin, i) => {
      if (times[i] > (removed.get(origin) ?? -1)) {
        live.set(origin, Math.max(live.get(origin) ?? 0, times[i]));
      }
    });
  }
  include(current.nodes, local.added);
  include(nodes, incoming.added);
  const here = current.nodes[current.preferred];
  const there = nodes[preferred];
  const choice = incoming.preferred > local.preferred ||
    (incoming.preferred === local.preferred && there < here) ? there : here;
  const joined = Array.from(live.keys());
  // Keep the preferred server and newest additions at capacity. If peers
  // removed each other's last server there must still be one usable origin.
  if (!joined.length) {
    joined.push(choice);
    live.set(choice, removed.get(choice) ?? 0);
  }
  joined.sort((a, b) => (live.get(a) ?? 0) - (live.get(b) ?? 0) || (a < b ? -1 : a > b ? 1 : 0));
  while (joined.length > limit) joined.splice(joined[0] === choice ? 1 : 0, 1);
  const tombstones: Removal[] = [];
  removed.forEach((at, origin) => {
    if (!live.has(origin)) tombstones.push({ origin, at });
  });
  current.nodes = joined;
  current.preferred = Math.max(0, joined.indexOf(choice));
  local.preferred = Math.max(local.preferred, incoming.preferred);
  local.added = joined.map((origin) => live.get(origin) ?? 0);
  local.removed = latest(tombstones);
}
