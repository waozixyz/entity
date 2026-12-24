import { ServerDialog } from "../account/server-view";
import {
  pairCode,
  pairComparison,
  pairLeaving,
  pairState,
  serverScreen
} from "../account/server";
import { accountAction } from "../account/state";
import "../account/account.css";

// Regression harness for Android Back during a pairing: the real ServerDialog
// with both devices already showing the comparison digits, the state the Moto
// was in when Back closed the whole flow without asking. Escape here travels
// the same native key path as Android Back (zx_ui_back sends key 0xff1b).
// Build with --sdk-from . --target native, then:
// ziran/tools/private-app python3 tests/pair-back.py build/pair-back
accountAction.value = "server";
serverScreen.value = "pair-show";
pairCode.value = "inbe-link://127.0.0.1:8930/pair-back-test";
pairState.value = "pending";
pairComparison.value = "492813";

const probe = () => {
  // The driver cannot hear console.log from a binding, so it reads the state
  // out of the window title, which re-evaluates when a signal it reads changes.
  return (
    "Pair back " +
    JSON.stringify({
      action: accountAction.value,
      screen: serverScreen.value,
      leaving: pairLeaving.value,
      comparison: pairComparison.value,
      state: pairState.value
    })
  );
};

export default () => (
  // The title binding re-evaluates like any other, but its type is a string.
  <window title={probe as unknown as string} w={390} h={700}>
    <ServerDialog locale={() => 0} appName="Entity" />
  </window>
);
