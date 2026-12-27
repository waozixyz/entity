// Synthetic navigation only. Use the real PIN fields and dialog cancellation.
import { ServerDialog } from "../account/server-view";
import { serverScreen } from "../account/server";
import { accountAction } from "../account/state";
import "../account/account.css";

function openPin(screen: string): void {
  accountAction.value = "server";
  serverScreen.value = screen;
}

export default () => (
  <window title="PIN keyboard" w={390} h={700}>
    <main>
      <button id="test-setup" onClick={() => openPin("pin-setup")}>Setup</button>
      <button id="test-unlock" onClick={() => openPin("unlock")}>Unlock</button>
      <ServerDialog locale={() => 0} appName="Entity" />
    </main>
  </window>
);
