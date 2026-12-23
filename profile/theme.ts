import {
  fromSystemTheme,
  systemTheme,
  type SystemThemeController
} from "ziran/mui/system";
import { createTheme, type Theme } from "ziran/mui/theme";
import { mixColor, contrastText } from "ziran/mui/colors";
import { chooseProfileStyle, displayedAppearance } from "./state";

// One pair per accent in the Entity v1 range. Each pair stays legible as text
// as well as a filled button. Index zero uses the platform accent.
const light = [
  "",
  "#05659B",
  "#005E74",
  "#23653B",
  "#9D4414",
  "#7153A2",
  "#A42958",
  "#A33A35",
  "#526637",
  "#79542D",
  "#47474F",
  "#006B5C",
  "#364DB8",
  "#92417F",
  "#006975",
  "#665700"
];
const dark = [
  "",
  "#8FCEFF",
  "#82D6EE",
  "#95D6A4",
  "#FFB58E",
  "#D2BAFF",
  "#FFB0C9",
  "#FFB3AD",
  "#BBD19B",
  "#F1C090",
  "#CCCCD5",
  "#7BD9C5",
  "#B8C3FF",
  "#F9AFDF",
  "#7BD7E3",
  "#E9CA65"
];

export function profileAccent(index: number, night: boolean): string {
  return night ? dark[index] : light[index];
}

// Embedded apps and the shell share one platform reader and one resolved palette.
// A host that supplies its own fixed colors never registers this controller.
const plainLabels = createTheme({
  typography: { button: { textTransform: "none" } }
})!.style;
let shared: SystemThemeController | undefined;
let refreshPalette: (() => void) | undefined;
// A choice resolved outside frame() still has to reach the views that wait for it.
let chosen = false;

// Resolve the window color, controls and palette in the same input render.
export function applyProfileStyle(key: string, setting: number) {
  chooseProfileStyle(key, setting);
  refreshPalette?.();
  chosen = refreshPalette !== undefined;
}

export function hasProfileTheme(): boolean {
  return shared !== undefined;
}

export function profileNight(): boolean {
  if (shared === undefined) {
    return false;
  }
  const result = shared.result.value;
  return result.state === "ready" && result.theme.mode === "dark";
}
// A host may supply Material overrides for the whole process. Embedded views
// can acquire the controller before the host registers its preferences.
type Customize = (base: Theme, night: boolean, surface: string) => Theme;
let customize: Customize | undefined;

export function profileTheme(host?: Customize): SystemThemeController {
  if (host !== undefined) {
    customize = host;
  }
  if (shared !== undefined) {
    return shared;
  }
  const device = systemTheme();
  const result = { value: device.result.value },
    theme = { value: device.theme.value };
  let previous = displayedAppearance();
  function update() {
    const raw = device.result.value,
      p = displayedAppearance();
    previous = p;
    if (
      raw.state !== "ready" ||
      (p.theme === 0 && p.accent === 0 && p.text_scale === 100 && p.theme_flags === 0)
    ) {
      result.value = raw;
      theme.value = device.theme.value;
      return;
    }
    const base = raw.theme;
    const night = p.theme === 0 ? base.mode === "dark" : p.theme === 2;
    const contrast = base.highContrast || (p.theme_flags & 1) !== 0;
    const accent = p.accent
      ? profileAccent(p.accent, night)
      : night === (base.mode === "dark")
        ? base.colors.accent
        : night
          ? "#84D5C5"
          : "#006B5E";
    const custom = p.theme !== 0 || p.accent !== 0;
    const tint = night ? "#101014" : "#FFFFFF";
    const bg = custom
      ? mixColor(tint, accent, night ? 0.03 : 0.025)
      : base.colors.window;
    const text = contrast
      ? night
        ? "#FFFFFF"
        : "#000000"
      : custom
        ? night
          ? "#F3F1F5"
          : "#1C1B20"
        : base.colors.text;
    const selection = custom
      ? mixColor(bg, accent, night ? 0.27 : 0.17)
      : base.colors.selection;
    const colors = {
      window: bg,
      text,
      surface: custom ? bg : base.colors.surface,
      surfaceContainer: custom
        ? mixColor(bg, accent, night ? 0.115 : 0.075)
        : base.colors.surfaceContainer,
      surfaceRaised: custom
        ? mixColor(bg, accent, night ? 0.16 : 0.045)
        : base.colors.surfaceRaised,
      surfaceText: custom || contrast ? text : base.colors.surfaceText,
      field: custom ? mixColor(bg, accent, night ? 0.09 : 0.05) : base.colors.field,
      fieldText: custom || contrast ? text : base.colors.fieldText,
      border: contrast ? text : custom ? mixColor(bg, text, 0.33) : base.colors.border,
      accent,
      accentText: custom ? contrastText(accent) : base.colors.accentText,
      // The pairs above are legible as text, a desktop's fill color often isn't.
      accentInk: accent === base.colors.accent ? base.colors.accentInk : accent,
      placeholder: custom || contrast ? undefined : base.colors.placeholder,
      selection,
      selectionText: custom ? contrastText(selection) : base.colors.selectionText,
      disabledText: custom ? mixColor(bg, text, 0.55) : base.colors.disabledText
    };
    result.value = {
      state: "ready",
      theme: {
        source: base.source,
        name: base.name,
        mode: night ? "dark" : "light",
        colors,
        metrics: base.metrics,
        highContrast: contrast,
        reducedMotion: base.reducedMotion || (p.theme_flags & 2) !== 0,
        fontSize: (base.fontSize * p.text_scale) / 100,
        fontWeight: base.fontWeight,
        fontFamily: base.fontFamily
      }
    };
    const own = fromSystemTheme(result.value.theme);
    // Without this class a desktop paints filled buttons in its own accent.
    if (own !== undefined && accent !== base.colors.accent) {
      own.className += " mui-own-primary";
    }
    theme.value = own;
  }
  function displayTheme(): Theme | undefined {
    const current = result.value;
    const base = theme.value;
    if (customize === undefined || base === undefined || current.state !== "ready") {
      return base;
    }
    return customize(base, current.theme.mode === "dark", current.theme.colors.surface);
  }
  refreshPalette = update;
  update();
  shared = {
    result,
    theme,
    ready: () => theme.value !== undefined,
    className: () => displayTheme()?.className ?? "mui",
    due: device.due,
    // The apps' button labels stay as written on every platform.
    style: () => {
      const style = displayTheme()?.style;
      return style === undefined ? "visibility:hidden" : style + plainLabels;
    },
    frame: (time: number) => {
      const changed = device.frame(time),
        next = displayedAppearance(),
        applied = chosen;
      chosen = false;
      if (
        !changed &&
        !applied &&
        (next === previous ||
          (next.theme === previous.theme &&
            next.accent === previous.accent &&
            next.text_scale === previous.text_scale &&
            next.theme_flags === previous.theme_flags))
      ) {
        previous = next;
        return false;
      }
      update();
      return true;
    }
  };
  return shared;
}
