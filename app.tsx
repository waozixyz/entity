import { signal } from "ziran";
import { systemTheme } from "ziran/mui/system";
import { t } from "./locale";
import {
  languageCodes,
  languageDirections,
  systemLanguage
} from "ziran/i18n/languages";
import { startStandaloneAccounts } from "./account/standalone";
import { NativeProfileScreen } from "./screens/native-profile";
import { profileLanguage, profilePicture } from "./profile/state";
import { copyPicture } from "./pictures/choice";

const appearance = systemTheme();
const frameAccounts = startStandaloneAccounts();
const pictureApp = signal("entity");

export function EntityService(request: string): string {
  if (request === "api") {
    return '{"id":"entity","api":1}';
  }
  if (request.slice(0, 5) === "open:") {
    const app = request.slice(5);
    if (app.length > 0 && app.length <= 63) {
      pictureApp.value = app;
      return '{"status":"ok"}';
    }
  }
  if (request.slice(0, 8) === "picture:") {
    const app = request.slice(8);
    if (app.length > 0 && app.length <= 63) {
      const selected = profilePicture(app);
      if (selected !== undefined) {
        return JSON.stringify(copyPicture(selected));
      }
    }
  }
  return '{"status":"unavailable"}';
}

function locale(): number {
  const chosen = profileLanguage();
  const code = chosen !== "" ? chosen : systemLanguage();
  for (let index = 0; index < languageCodes.length; index++) {
    if (languageCodes[index] === code) {
      return index;
    }
  }
  return 0;
}

function frame(time: number): boolean {
  const themeChanged = appearance.frame(time);
  const accountsChanged = frameAccounts();
  return themeChanged || accountsChanged;
}

export function App() {
  return (
    <main
      className={appearance.className()}
      style={appearance.style()}
      onFrame={frame}
      lang={languageCodes[locale()]}
      dir={languageDirections[locale()]}
    >
      <NativeProfileScreen
        active={() => true}
        locale={locale}
        pictureApp={() => pictureApp.value}
        unlocked={() => false}
      />
    </main>
  );
}

export default (
  <window
    title="Entity"
    w={700}
    h={800}
    bg={
      appearance.result.value.state === "ready"
        ? appearance.result.value.theme.colors.window
        : undefined
    }
  >
    <App />
  </window>
);
