// A chosen appearance reaches an app that takes its colors when frame() reports a change.
import { print } from "ziran";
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
print("ok profile theme");
