import { createResourceI18n } from "ziran/i18n/resources";
import catalog0 from "./game-panel-locales/en.txt?resource";
import catalog1 from "./game-panel-locales/cs.txt?resource";
import catalog2 from "./game-panel-locales/de.txt?resource";
import catalog3 from "./game-panel-locales/es.txt?resource";
import catalog4 from "./game-panel-locales/fr.txt?resource";
import catalog5 from "./game-panel-locales/id.txt?resource";
import catalog6 from "./game-panel-locales/it.txt?resource";
import catalog7 from "./game-panel-locales/ja.txt?resource";
import catalog8 from "./game-panel-locales/ko.txt?resource";
import catalog9 from "./game-panel-locales/pt.txt?resource";
import catalog10 from "./game-panel-locales/ru.txt?resource";
import catalog11 from "./game-panel-locales/zh.txt?resource";

const codes = ["en", "cs", "de", "es", "fr", "id", "it", "ja", "ko", "pt", "ru", "zh"];
const lookup = createResourceI18n([
  catalog0,
  catalog1,
  catalog2,
  catalog3,
  catalog4,
  catalog5,
  catalog6,
  catalog7,
  catalog8,
  catalog9,
  catalog10,
  catalog11
]);

function languageIndex(code: string): number {
  for (let index = 0; index < codes.length; index++) {
    if (codes[index] === code) {
      return index;
    }
  }
  return -1;
}

export function panelLanguage(code: string): boolean {
  return languageIndex(code) >= 0;
}

export function panelText(code: string, key: string, first = "", second = ""): string {
  const index = languageIndex(code);
  if (index < 0) {
    return "";
  }
  let value = lookup(index, key);
  const at = value.indexOf("%s") >= 0 ? value.indexOf("%s") : value.indexOf("%d");
  if (at >= 0) {
    value = value.slice(0, at) + first + value.slice(at + 2);
  }
  const next = value.indexOf("%s") >= 0 ? value.indexOf("%s") : value.indexOf("%d");
  return next < 0 ? value : value.slice(0, next) + second + value.slice(next + 2);
}
