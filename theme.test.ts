// A chosen appearance reaches an app that takes its colors when frame() reports a change.
import { print } from "ziran";
import { saveLocalStyle } from "./profile/local-style";
import { profile } from "./profile/state";
import { applyProfileStyle, profileTheme } from "./profile/theme";

const appearance = profileTheme();
let time = 1000;
if (!appearance.style().includes("--mui-button-transform:none")) {
  throw new Error("the theme turns button labels into capitals");
}
appearance.frame(time);
time += 1000;
if (appearance.frame(time)) {
  throw new Error("an unchanged appearance was reported");
}
for (const mode of [2, 1, 0]) {
  applyProfileStyle("mode", mode);
  time += 16;
  if (!appearance.frame(time)) {
    throw new Error("a chosen appearance was not reported");
  }
  time += 16;
  if (appearance.frame(time)) {
    throw new Error("a chosen appearance was reported twice");
  }
}
// The profile can't be edited without a window, so this stores the choice itself.
function chooseAccent(accent: number): void {
  saveLocalStyle(profile.value.owner_id, profile.value, "accent", accent);
  time += 16;
  appearance.frame(time);
}
function ownColor(): boolean {
  return appearance.className().split(" ").includes("mui-own-primary");
}
if (ownColor()) {
  throw new Error("the desktop's own accent was taken for a chosen color");
}
chooseAccent(3);
if (!ownColor()) {
  throw new Error("a desktop would paint buttons in its accent, not in the chosen color");
}
chooseAccent(0);
if (ownColor()) {
  throw new Error("the chosen color is still reported after it was taken back");
}
// Larger text changes no color: links and hints keep the ones the desktop reads well.
function token(name: string): string {
  return appearance
    .style()
    .split("--mui-" + name + ":")
    .pop()!
    .split(";")[0];
}
const colors = ["primary-main", "primary-ink", "placeholder"];
const before = colors.map(token).join(" ");
saveLocalStyle(profile.value.owner_id, profile.value, "scale", 125);
time += 16;
appearance.frame(time);
if (colors.map(token).join(" ") !== before) {
  throw new Error("larger text changed colors: " + before + " to " + colors.map(token));
}
print("ok profile theme");
