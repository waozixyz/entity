import { contrastRatio, mixColor } from "ziran/mui/colors";
import {
  levelRecordsService,
  pumpLevelRecords,
  pumpLevelAdoption
} from "./profile/level-records";
import { levelPublications, pumpLevelPublications } from "./profile/level-publications";
import { pumpGameServices } from "./profile/game-services";
import {
  leaderboard as leaderboardService,
  completions as completionService,
  gameCoins as coinService,
  gameShop as shopService,
  dew as dewService,
  publications as publicationService
} from "./profile/game-services";

export function leaderboard(request: string): string {
  return leaderboardService(request);
}

export function completions(request: string): string {
  return completionService(request);
}

export function gameCoins(request: string): string {
  return coinService(request);
}

export function gameShop(request: string): string {
  return shopService(request);
}

export function dew(request: string): string {
  return dewService(request);
}

export function publications(request: string): string {
  return request.startsWith("{")
    ? levelPublications(request)
    : publicationService(request);
}

import {
  accountSession,
  allowTemporaryAccounts,
  joinedTemporary,
  syncScope,
  temporaryStatus
} from "./account/state";
import { accountTemporary } from "./account/temporary";
import { isHex } from "ziran/bytes/hex";
import { isObject } from "ziran/json/json";
import { profile } from "./profile/state";
import { profileSyncReady, profileSyncStatus } from "./profile/sync";
import { gameBestKind, gameBestService } from "./profile/game-best";
import { gameProgressService } from "./profile/game-progress";
import { parseJson, type Element } from "ziran";
import { createAchievements, type Achievement } from "./profile/achievements";
import { createTheme } from "ziran/mui/theme";
import { languageCodes, languageDirections } from "ziran/i18n/languages";
import { startStandaloneAccounts } from "./account/standalone";
import { NativeProfileScreen } from "./screens/native-profile";
import { profileLanguage, recordPictureAppUse } from "./profile/state";
import { GameIcon, GamePanels } from "./profile/game-panels";
import { panelLanguage } from "./profile/game-panels-copy";
import { pumpReferrals } from "./profile/referrals";

// Entity's profile inside another app's window, for hosts in any frontend:
// a TSX app places the element, a love game shows it with love.ui. The
// profile, account and pictures are the same documents the Entity app uses.

export interface HostedProfile {
  // True when the game already calls pumpAccounts on every frame.
  hostPumpsAccounts?: boolean;
  // A host can supply a live, serialized snapshot across the guest boundary.
  achievements?: { title: string; label: string; read: () => string };
  section?: string;
  invitation?: string;
  edition?: string;
  // The host app's id: its picture choice and its unlocked picture set.
  app: string;
  // True for apps that upload data counted against the account's storage
  // allowance, such as Diary and the apps that include it. Other apps leave
  // it out and their Dew page shows no storage use or plans.
  storage?: boolean;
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
let hostedRevision = 0;

export function temporaryAccounts(allowed: boolean): void {
  allowTemporaryAccounts(allowed);
}

export function pumpAccounts(): boolean {
  const changed = frameAccounts();
  const session = accountSession();
  const levelsChanged = pumpLevelRecords(session === undefined ? "" : session.owner);
  const adoptionChanged = session !== undefined && pumpLevelAdoption(session.owner);
  const scope = accountTemporary.value ? undefined : syncScope();
  const publicationsChanged = pumpLevelPublications(scope);
  const referralsChanged = pumpReferrals(scope);
  const servicesChanged = pumpGameServices(scope, profileSyncStatus.value === "failed");
  const updated =
    servicesChanged ||
    levelsChanged ||
    adoptionChanged ||
    publicationsChanged ||
    referralsChanged ||
    changed;
  if (updated) {
    hostedRevision++;
  }
  return updated;
}

export function records(request: string): string {
  const session = accountSession();
  const owner = session === undefined ? undefined : session.owner;
  const parsed = parseJson(request);
  if (parsed.ok && isObject(parsed.value) && parsed.value.operation === "joined") {
    const account = parsed.value.account;
    if (owner === undefined) {
      return '{"status":"unavailable"}';
    }
    if (typeof account !== "string" || !isHex(account, 64)) {
      return '{"status":"rejected"}';
    }
    return joinedTemporary(owner, account)
      ? '{"status":"done"}'
      : '{"status":"failed"}';
  }
  if (parsed.ok && isObject(parsed.value) && parsed.value.kind === gameBestKind) {
    return gameBestService(owner, parsed.value);
  }
  const value = profile.value;
  const origin = value.nodes[value.preferred];
  return gameProgressService(
    owner,
    () => owner !== undefined && profileSyncReady(owner, origin),
    parsed.ok ? parsed.value : undefined,
    () => temporaryStatus(owner ?? "")
  );
}

export function levelRecords(request: string): string {
  const session = accountSession(),
    owner = session === undefined ? undefined : session.owner;
  const value = profile.value,
    origin = value.nodes[value.preferred];
  return levelRecordsService(
    owner,
    owner !== undefined && profileSyncReady(owner, origin),
    request
  );
}

function token(name: string, value: string): string {
  return "--mui-" + name + ":" + value + ";";
}

// A field is found by its edge, which needs three to one against what is around it.
// Hosts choose their border for decoration, so it moves toward the text until it does.
function fieldEdge(colors: HostedProfile): string {
  let edge = colors.border;
  for (let step = 1; step <= 10; step++) {
    if (
      contrastRatio(edge, colors.surface) >= 3 &&
      contrastRatio(edge, colors.background) >= 3
    ) {
      break;
    }
    edge = mixColor(colors.border, colors.text, step / 10);
  }
  return edge;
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
    token("outline", fieldEdge(colors)) +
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
  const gamePanels =
    options.app === "shovey" ||
    options.section === "dew" ||
    options.section === "leaderboard";
  if (
    gamePanels &&
    (!panelLanguage(options.language) ||
      (options.edition !== "direct" &&
        options.edition !== "fdroid" &&
        options.edition !== "gplay"))
  ) {
    return undefined;
  }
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
  const awards = options.achievements;
  const registry = awards ? createAchievements(() => awards.title) : undefined;
  if (awards && registry) {
    registry.register({
      id: app,
      label: () => awards.label,
      icon: (path) => (path ? <GameIcon path={path} /> : undefined),
      read: () => {
        const revision = awards.read();
        if (!revision) {
          return undefined;
        }
        const snapshot = parseJson(revision);
        if (!snapshot.ok) {
          return undefined;
        }
        const data = snapshot.value as { owner: string; achievements: Achievement[] };
        if (data.owner !== (accountSession()?.owner ?? "")) {
          return undefined;
        }
        return { revision, achievements: data.achievements };
      }
    });
  }
  const style =
    theme.style + hostStyle(options) + (gamePanels ? "height:100%;width:100%;" : "");
  let panelBack: () => boolean = () => false;
  const content = gamePanels ? (
    <GamePanels
      registerBack={(back: () => boolean) => {
        panelBack = back;
      }}
      section={options.section ?? "profile"}
      edition={options.edition ?? ""}
      app={app}
      storage={options.storage === true}
      invitation={options.invitation ?? ""}
      language={options.language}
      locale={locale}
      profileScreen={(active, actions) => (
        <NativeProfileScreen
          achievements={registry}
          actions={actions}
          active={active}
          fill={true}
          locale={locale}
          pictureApp={() => app}
          requireAccountForName={true}
        />
      )}
    />
  ) : (
    <NativeProfileScreen
      active={() => true}
      fill={true}
      locale={locale}
      pictureApp={() => app}
    />
  );
  let shownRevision = hostedRevision;
  return (
    <main
      className={theme.className}
      style={style}
      onKeyDown={(event) => event.key === "Escape" && panelBack()}
      onFrame={() => {
        if (!options.hostPumpsAccounts) {
          pumpAccounts();
        }
        const changed = shownRevision !== hostedRevision;
        shownRevision = hostedRevision;
        return recordPictureAppUse(app) || changed;
      }}
      lang={languageCodes[locale()]}
      dir={languageDirections[locale()]}
    >
      {content}
    </main>
  );
}
