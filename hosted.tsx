import { pumpGameServices } from "./profile/game-services";
import { leaderboard as leaderboardService, completions as completionService, gameShop as shopService, dew as dewService, publications as publicationService } from "./profile/game-services";
export function leaderboard(request: string): string { return leaderboardService(request); }
export function completions(request: string): string { return completionService(request); }
export function gameShop(request: string): string { return shopService(request); }
export function dew(request: string): string { return dewService(request); }
export function publications(request: string): string { return publicationService(request); }
import { accountSession, syncScope } from "./account/state";
import { profile } from "./profile/state";
import { profileSyncReady, profileSyncStatus } from "./profile/sync";
import { gameProgressService } from "./profile/game-progress";
import type { Element } from "ziran";
import { createTheme } from "ziran/mui/theme";
import { languageCodes, languageDirections } from "ziran/i18n/languages";
import { startStandaloneAccounts } from "./account/standalone";
import { NativeProfileScreen } from "./screens/native-profile";
import { profileLanguage, recordPictureAppUse } from "./profile/state";
import { GamePanels } from "./profile/game-panels";
import { panelLanguage } from "./profile/game-panels-copy";

// Entity's profile inside another app's window, for hosts in any frontend:
// a TSX app places the element, a love game shows it with love.ui. The
// profile, account and pictures are the same documents the Entity app uses.

export interface HostedProfile {
  section?: string;
  edition?: string;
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

export function pumpAccounts(): boolean {
  const changed = frameAccounts();
  return pumpGameServices(syncScope(), profileSyncStatus.value === "failed") || changed;
}

export function records(request: string): string {
  const session = accountSession();
  const owner = session === undefined ? undefined : session.owner;
  const value = profile.value;
  const origin = value.nodes[value.preferred];
  return gameProgressService(owner, owner !== undefined && profileSyncReady(owner, origin), request);
}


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
  const gamePanels = options.app === "shovey" || options.section === "dew" || options.section === "leaderboard";
  if (gamePanels && (!panelLanguage(options.language) || (options.edition !== "direct" && options.edition !== "fdroid" && options.edition !== "gplay"))) return undefined;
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
        const changed = pumpAccounts();
        return recordPictureAppUse(app) || changed;
      }}
      lang={languageCodes[locale()]}
      dir={languageDirections[locale()]}
    >
      {gamePanels ? <GamePanels
        section={options.section ?? "profile"}
        edition={options.edition ?? ""}
        app={app}
        language={options.language}
        locale={locale}
        profileScreen={(active) => <NativeProfileScreen active={active} fill={true} locale={locale} pictureApp={() => app} />}
      /> : <NativeProfileScreen
        active={() => true}
        fill={true}
        locale={locale}
        pictureApp={() => app}
      />}
    </main>
  );
}
