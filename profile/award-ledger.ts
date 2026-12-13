// The host owns one ledger per profile. Only public catalog identifiers are
// process-wide, so encrypted rows can be validated before a screen is opened.
const known: Record<string, boolean> = {};

export function knownAward(id: string) {
  return known["$" + id] === true;
}

export interface AwardRule {
  id: string;
  metric: string;
  target: number;
}

export interface AwardMeasurements {
  revision: string;
  counts: Record<string, number>;
}

export interface AwardSource {
  rules: AwardRule[];
  measure: () => AwardMeasurements | undefined;
}

export interface AwardLedger {
  register: (source: AwardSource) => void;
  catalog: () => string;
  qualified: () => string[];
  restore: (days: Record<string, number>) => void;
  day: (id: string) => number | undefined;
  revision: () => number;
}

export function createAwardLedger(): AwardLedger {
  const sources: AwardSource[] = [];
  const ids: string[] = [];
  let saved: Record<string, number> = {},
    revision = 0,
    catalog = "";
  function register(source: AwardSource) {
    for (const rule of source.rules) {
      if (rule.id === "" || ids.includes(rule.id) || rule.target <= 0) {
        throw Error("Invalid achievement rule");
      }
      ids.push(rule.id);
      known["$" + rule.id] = true;
    }
    catalog = JSON.stringify(ids);
    sources.push(source);
  }
  function qualified() {
    const earned: string[] = [];
    for (const source of sources) {
      const data = source.measure();
      if (data === undefined) {
        continue;
      }
      for (const rule of source.rules) {
        if (data.counts[rule.metric] >= rule.target) {
          earned.push(rule.id);
        }
      }
    }
    return earned;
  }
  return {
    register,
    catalog: () => catalog,
    qualified,
    restore: (days) => {
      saved = days;
      revision++;
    },
    day: (id) => saved["$" + id],
    revision: () => revision
  };
}
