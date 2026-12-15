import { parseJson, readData, signal, writeData } from "ziran";
import { isObject } from "ziran/json/json";

// Entity account documents are shared between desktop applications. Keep the
// display settings outside those documents, including the signed-out profile.
const defaults = { theme: 0, accent: 0, text_scale: 100, theme_flags: 0 };
const current = signal(defaults);
let host = "entity";
let loaded = "";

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

export function localStyle(owner: string) {
  const key = "display-" + host + "-" + (owner || "guest");
  if (loaded !== key) {
    const saved = readData<string>("entity", key, "");
    const value = saved ? parseJson(saved).value : undefined;
    current.value =
      isObject(value) &&
      valid(value.theme, 0, 2) &&
      valid(value.accent, 0, 15) &&
      valid(value.text_scale, 85, 130) &&
      valid(value.theme_flags, 0, 3)
        ? {
            theme: value.theme,
            accent: value.accent,
            text_scale: value.text_scale,
            theme_flags: value.theme_flags
          }
        : defaults;
    loaded = key;
  }
  return current.value;
}

export function saveLocalStyle(owner: string, key: string, setting: number) {
  const next = { ...localStyle(owner) };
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
  current.value = value;
}
