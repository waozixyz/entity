import { print, writeData } from "ziran";
import { localStyle, saveLocalStyle, setStyleHost } from "../profile/local-style";

// Build it with --target native, then: ziran/tools/private-app stdbuf -oL PROGRAM
const plain = { theme: 0, accent: 0, text_scale: 100, theme_flags: 0 };
const old = { theme: 2, accent: 3, text_scale: 115, theme_flags: 1, theme_changed: 5 };
const never = { ...old, theme_changed: 0 };

function same(name: string, actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw name + ": " + JSON.stringify(actual);
  }
}

let done = false;
function check(): boolean {
  if (done) {
    return false;
  }
  done = true;
  const { theme_changed: _, ...taken } = old;
  setStyleHost("breeze");
  same("nothing chosen", localStyle("a", never), plain);
  same("choice of an older version", localStyle("a", old), taken);
  saveLocalStyle("a", old, "scale", 130);
  same("changing one keeps the others", localStyle("a", old), {
    ...taken,
    text_scale: 130
  });
  setStyleHost("breeze");
  same("read again", localStyle("a", old), { ...taken, text_scale: 130 });
  saveLocalStyle("a", old, "reset", 0);
  same("reset", localStyle("a", old), plain);
  setStyleHost("breeze");
  same("reset, read again", localStyle("a", old), plain);
  same("another account", localStyle("b", old), taken);
  writeData("entity", "display-breeze-c", JSON.stringify({ ...plain, theme: 1 }));
  same("own choice wins", localStyle("c", old), { ...plain, theme: 1 });
  print("PASS style of an older version is kept until another is chosen");
  return false;
}

export default (
  <window title="Style of an older version" w={320} h={200}>
    <main onFrame={check} />
  </window>
);
