import { signal } from "ziran";
import { profileTheme } from "./profile/theme";
import { t } from "./locale";
import {
  languageCodes,
  languageDirections,
  systemLanguage
} from "ziran/i18n/languages";
import { startStandaloneAccounts } from "./account/standalone";
import {
  connectPairingScanner,
  offerDirectPairing,
  offerPairing
} from "./account/server";
import { startPairing } from "./account/pairing/api";
import { readLanPairingCode, startLanPairing } from "./account/pairing/lan";
import { boundTransport } from "./account/pairing/bound";
import { parseCode } from "./account/pairing/protocol";
import type { ScanStatus } from "./account/server";
import { Platform } from "react-native";
import * as camera from "ziran/camera/camera";
import * as server from "ziran/server/server";
import * as socket from "ziran/websocket/websocket";
import { decodeImage } from "ziran/qr/frame";
import type { Resource } from "ziran";
import { NativeProfileScreen } from "./screens/native-profile";
import { profileLanguage, profilePicture } from "./profile/state";
import { copyPicture } from "./pictures/choice";

const appearance = profileTheme();
const frameAccounts = startStandaloneAccounts();
// The standalone app offers relay pairing independently of local pairing.
offerPairing({ start: startPairing, bound: boundTransport, parse: parseCode });
// Without a node, both devices only need the same local network. A browser
// cannot listen on it, and ziran/server does not run on Windows.
if (Platform.OS !== "web" && Platform.OS !== "windows") {
  offerDirectPairing({
    start: (options) => startLanPairing(options, { server, socket }),
    parse: readLanPairingCode
  });
}
// Only the Entity app ships the camera; hosts that embed Entity pair by
// pasting the code.
function scanStatus(status: camera.Status): ScanStatus {
  return {
    state: status.state,
    reason: status.reason,
    frame: status.frame,
    preview: status.preview as Resource | undefined,
    luma: status.luma
  };
}
connectPairingScanner({
  open: () => scanStatus(camera.open("back")),
  poll: () => scanStatus(camera.poll()),
  close: () => {
    camera.close();
  },
  settings: () => scanStatus(camera.openSettings()),
  decode: (luma) => {
    const read = decodeImage(luma);
    return read.ok ? (read as { ok: true; text: string }).text : "";
  }
});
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
      />
    </main>
  );
}

export default (
  <window
    title="Entity"
    w={1000}
    h={760}
    bg={
      appearance.result.value.state === "ready"
        ? appearance.result.value.theme.colors.window
        : undefined
    }
  >
    <App />
  </window>
);
