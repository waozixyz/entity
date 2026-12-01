// A compiled game-shaped host fixture, using only the public app context.
// TSX composes the screen; native state keeps the marker document write.
import * as App from "kryon/app_context";
import { APP_FRAME, APP_IDENTIFY, APP_PROTOCOL } from "kryon/app_protocol";
import * as State from "canvas_profile_state";
import * as Rewards from "rewards";
import { Button } from "kryon/tsx/button";
import { Text } from "kryon/tsx/text";

export function Main(): s64 {
    const mode = App.AppMode();
    if (mode === APP_IDENTIFY) {
        if (Rewards.CanvasRewardsFixture() !== "consumer rewards") { return s64(0); }
        App.AppIdentity("entity.canvas.test");
        return s64(APP_PROTOCOL);
    }
    if (mode === APP_FRAME) {
        const session = App.AppSession();
        if (App.AppSupports("entity.profile")) {
            if (<Button session={session} props={{key: u64(20400), id: s32(20400),
                    bounds: {x: 20, y: 20, width: 160, height: 48}, label: "Profile"}}/>) {
                App.AppService("entity.profile", "open");
            }
            if (<Button session={session} props={{key: u64(20406), id: s32(20406),
                    bounds: {x: 20, y: 210, width: 160, height: 48}, label: "Read picture"}}/>) {
                App.DocumentWrite("picture", App.AppService("entity.profile", "picture"));
                if (App.AppSupports("entity.asset") && App.AppSupports("entity.assets")) {
                    App.DocumentWrite("asset-root", App.AppService("entity.assets", ""));
                    App.DocumentWrite("asset-present", App.AppService("entity.asset", "assets/entity/pfp.webp"));
                    App.DocumentWrite("asset-missing", App.AppService("entity.asset", "assets/entity/../pfp.webp"));
                }
            }
        }
        <Text session={session} props={{key: u64(20401), bounds: {x: 20, y: 90, width: 300, height: 40},
            text: "Compiled canvas app"}}/>;
        if (<Button session={session} props={{key: u64(20405), id: s32(20405),
                bounds: {x: 20, y: 150, width: 160, height: 48}, label: "Save marker"}}/>) {
            State.SaveMarker(App.AppNow());
        }
        const input = App.AppFieldInput();
        if (input.text !== "") { App.DocumentWrite("received-input", input.text); }
        // Direct requests must also be denied when capability discovery says no.
        if (!App.AppSupports("entity.profile") && App.AppService("entity.profile", "open") !== "{\"status\":\"unavailable\"}") {
            App.DocumentWrite("mini-service-leak", "profile");
        }
        if (!App.AppSupports("entity.records") && App.AppService("entity.records", "status") !== "{\"status\":\"unavailable\"}") {
            App.DocumentWrite("mini-service-leak", "records");
        }
        if (!App.AppSupports("entity.dew") && App.AppService("entity.dew", "balance") !== "{\"status\":\"unavailable\"}") {
            App.DocumentWrite("mini-service-leak", "dew");
        }
        if (!App.AppSupports("entity.game-shop") && App.AppService("entity.game-shop", "status") !== "{\"status\":\"unavailable\"}") {
            App.DocumentWrite("mini-service-leak", "shop");
        }
        if (!App.AppSupports("entity.profile") && (App.AppSupports("entity.asset") || App.AppSupports("entity.assets") ||
            App.AppService("entity.asset", "assets/entity/pfp.webp") !== "{\"status\":\"unavailable\"}" ||
            App.AppService("entity.assets", "") !== "{\"status\":\"unavailable\"}")) {
            App.DocumentWrite("mini-service-leak", "assets");
        }
    }
    return s64(0);
}
