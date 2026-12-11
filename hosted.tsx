import type { Element } from "ziran";
import { createTheme } from "ziran/mui/theme";
import { languageCodes, languageDirections } from "ziran/i18n/languages";
import { startStandaloneAccounts } from "./account/standalone";
import { NativeProfileScreen } from "./screens/native-profile";
import { profileLanguage, recordPictureAppUse } from "./profile/state";

// Entity's profile inside another app's window, for hosts in any frontend:
// a TSX app places the element, a love game shows it with love.ui. The
// profile, account and pictures are the same documents the Entity app uses.

export interface HostedProfile {
  // The host app's id: its picture choice and its unlocked picture set.
  app: string;
  // The host's language as a code from the shared language registry.
  language: string;
  // True on touch screens: controls get Material's comfortable size.
  touch: boolean;
  // The host's colors as CSS colors.
  background: string;
  surface: string;
  text: string;
  border: string;
  accent: string;
  accentText: string;
}

const frameAccounts = startStandaloneAccounts();

function token(name: string, value: string): string {
  return "--mui-" + name + ":" + value + ";";
}

function hostStyle(colors: HostedProfile): string {
  return (
    token("background", colors.background) +
    token("surface", colors.surface) +
    token("surface-container", colors.background) +
    token("surface-raised", colors.surface) +
    token("text", colors.text) +
    token("surface-text", colors.text) +
    token("field", colors.surface) +
    token("field-text", colors.text) +
    token("divider", colors.border) +
    token("outline", colors.border) +
    token("primary-contrast", colors.accentText) +
    "background:" +
    colors.background +
    ";color:" +
    colors.text +
    ";"
  );
}

// Undefined when Entity has no catalog for the language or the colors are
// not valid CSS colors; the host reports the error.
function languageIndex(code: string): number {
  for (let index = 0; index < languageCodes.length; index++) {
    if (languageCodes[index] === code) {
      return index;
    }
  }
  return -1;
}

export function profileView(options: HostedProfile): Element | undefined {
  const host = languageIndex(options.language);
  const locale = (): number => {
    const chosen = languageIndex(profileLanguage());
    return chosen >= 0 ? chosen : host;
  };
  const theme = createTheme({
    mode: "light",
    palette: { primary: options.accent },
    density: options.touch ? "comfortable" : "standard",
    radius: 4,
    buttonRadius: 20
  });
  if (host < 0 || !theme) {
    return undefined;
  }
  const app = options.app;
  const style = theme.style + hostStyle(options);
  return (
    <main
      className={theme.className}
      style={style}
      onFrame={() => {
        const changed = frameAccounts();
        return recordPictureAppUse(app) || changed;
      }}
      lang={languageCodes[locale()]}
      dir={languageDirections[locale()]}
    >
      <NativeProfileScreen
        active={() => true}
        fill={true}
        locale={locale}
        pictureApp={() => app}
      />
    </main>
  );
}
