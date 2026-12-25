import { documents } from "ziran/storage/documents";
import { device } from "./lan-pairing-device";

// Keep the code inside the debug app. The driver reads snapshots via run-as.
const storage = documents("lan-pairing-test");
const views: string[] = [];
const step = device((line) => views.push(line));
let over = false;
let written = 0;

function frame(): boolean {
  if (over) return false;
  over = step();
  if (over || views.length !== written) {
    written = views.length;
    storage.write("result.json", JSON.stringify({ views, over }));
  }
  return !over;
}

export default (
  <window title="LAN pairing test" w={390} h={700}>
    <main onFrame={frame}>LAN pairing test</main>
  </window>
);
