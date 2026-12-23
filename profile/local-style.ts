import { parseJson, readData, signal, writeData } from "ziran";
import { isObject } from "ziran/json/json";

// Entity account documents are shared between desktop applications. Keep the
// display settings outside those documents, including the signed-out profile.
const defaults = { theme: 0, accent: 0, text_scale: 100, theme_flags: 0 };
const current = signal(defaults);
let host = "entity";
let loaded = "";
let chosen = false;

type Style = typeof defaults;
// Until December 2026 the account document held the choice, with its time.
type Stored = Style & { theme_changed: number };

export function setStyleHost(app: string) {
  host = app;
  loaded = "";
}

function valid(value: unknown, low: number, high: number): value is number {
  return (
    typeof value === "number" &&
    Math.floor(value) === value &&
    value >= low &&
    value <= high
  );
}

// An app nobody has chosen a style in shows the choice from the account document.
export function localStyle(owner: string, stored: Stored): Style {
  const key = "display-" + host + "-" + (owner || "guest");
  if (loaded !== key) {
    const saved = readData<string>("entity", key, "");
    const value = saved ? parseJson(saved).value : undefined;
    chosen = false;
    current.value = defaults;
    if (
      isObject(value) &&
      valid(value.theme, 0, 2) &&
      valid(value.accent, 0, 15) &&
      valid(value.text_scale, 85, 130) &&
      valid(value.theme_flags, 0, 3)
    ) {
      chosen = true;
      current.value = {
        theme: value.theme,
        accent: value.accent,
        text_scale: value.text_scale,
        theme_flags: value.theme_flags
      };
    }
    loaded = key;
  }
  const own = current.value;
  return chosen || stored.theme_changed <= 0
    ? own
    : {
        theme: stored.theme,
        accent: stored.accent,
        text_scale: stored.text_scale,
        theme_flags: stored.theme_flags
      };
}

export function saveLocalStyle(
  owner: string,
  stored: Stored,
  key: string,
  setting: number
) {
  const next = { ...localStyle(owner, stored) };
  if (key === "mode" && valid(setting, 0, 2)) {
    next.theme = setting;
  } else if (key === "accent" && valid(setting, 0, 15)) {
    next.accent = setting;
  } else if (key === "scale" && valid(setting, 85, 130)) {
    next.text_scale = setting;
  } else if (key === "contrast" || key === "motion") {
    const flag = key === "contrast" ? 1 : 2;
    next.theme_flags = setting ? next.theme_flags | flag : next.theme_flags & ~flag;
  } else if (key !== "reset") {
    return;
  }
  const value = key === "reset" ? defaults : next;
  writeData("entity", loaded, JSON.stringify(value));
  chosen = true;
  current.value = value;
}

// The look of the native Breeze (up to 2.1.62), unless there is any later choice.
export function migrateLocalStyle(
  owner: string,
  stored: Stored,
  theme: number,
  scale: number
) {
  localStyle(owner, stored);
  if (!chosen && stored.theme_changed <= 0) {
    saveLocalStyle(owner, stored, "mode", theme);
    saveLocalStyle(owner, stored, "scale", Math.min(130, Math.max(85, scale)));
  }
}
