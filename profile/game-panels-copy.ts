import { createI18n } from "ziran/i18n/i18n";
import catalog0 from "./game-panel-locales/en.txt";
import catalog1 from "./game-panel-locales/cs.txt";
import catalog2 from "./game-panel-locales/de.txt";
import catalog3 from "./game-panel-locales/es.txt";
import catalog4 from "./game-panel-locales/fr.txt";
import catalog5 from "./game-panel-locales/id.txt";
import catalog6 from "./game-panel-locales/it.txt";
import catalog7 from "./game-panel-locales/ja.txt";
import catalog8 from "./game-panel-locales/ko.txt";
import catalog9 from "./game-panel-locales/pt.txt";
import catalog10 from "./game-panel-locales/ru.txt";
import catalog11 from "./game-panel-locales/zh.txt";

const codes = ["en", "cs", "de", "es", "fr", "id", "it", "ja", "ko", "pt", "ru", "zh"];
const lookup = createI18n([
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
