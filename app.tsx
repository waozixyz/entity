import { systemTheme } from "../../../modules/mui/system";

const appearance = systemTheme();
import { signal } from "ziran/ui";
import { readData, writeData } from "ziran";
import { t } from "./locale";
import {
  languageCodes,
  languageNames,
  languageDirections
} from "../../../modules/i18n/languages";
import { startStandaloneAccounts } from "./account/standalone";
import { ProfileScreen } from "./screens/profile";

const frameAccounts = startStandaloneAccounts();
const locale = signal<number>(readData("entity", "language", 0));

function setLocale(value: string) {
  for (let index = 0; index < languageCodes.length; index++) {
    if (String(index) === value) {
      locale.value = index;
      writeData("entity", "language", index);
      return;
    }
  }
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
      lang={languageCodes[locale.value]}
      dir={languageDirections[locale.value]}
    >
      <label htmlFor="entity-language">{t(locale.value, "language")}</label>
      <select id="entity-language" value={String(locale.value)} onChange={setLocale}>
        {languageNames.map((name, index) => (
          <option
            key={languageCodes[index]}
            value={String(index)}
            lang={languageCodes[index]}
            dir={languageDirections[index]}
          >
            {name}
          </option>
        ))}
      </select>
      <ProfileScreen
        active={() => true}
        locale={() => locale.value}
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
