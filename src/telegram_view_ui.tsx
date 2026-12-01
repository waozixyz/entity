import * as S from "telegram_view";
import * as App from "kryon/app_context";
import { Session } from "kryon/session";
import { Rectangle } from "kryon/geometry";
import * as NativeText from "kryon/text";
import * as NativeScroll from "kryon/scroll";
import { Text } from "kryon/tsx/text";
import { Button } from "kryon/tsx/button";
import { Scroll } from "kryon/tsx/scroll";
import { TextUntilNul } from "std/text_buffer";

function Line(session: Session, key: u64, value: string, bounds: Rectangle, font: s32): void {
    <Text session={session} props={{key: key, text: value, bounds: bounds, size: font, wrap: NativeText.Wrap.TextWrapAuto}}/>;
}

// Status, primary action, review, operation and Stars consent in the frame's
// order; every press goes through the checked native actions, so the scoped
// children stay pure.
function Body(session: Session, view: NativeScroll.ScrollResult, model: NativeRef<S.TelegramModel>, navigation: boolean): void {
    const scale = model.scale;
    const width = model.width;
    const font = model.font;
    const x = view.content.x + (view.content.width - width) * float32(0.5);
    let y = view.content.y + float32(16) * scale;
    if (navigation) {
        let back = App.AppLocale("entity.back");
        if (back === "" || back === "entity.back") { back = "Back"; }
        if (<Button session={session} props={{key: u64(77001), id: s32(77001), label: back,
            bounds: {x: x, y: y, width: width, height: float32(44) * scale}}}/>) {
            nativeSet(nativeRef(S.telegram_open), false);
            S.TelegramClearStarsReview();
        }
        y += float32(56) * scale;
    }
    Line(session, u64(77002), "Telegram", {x: x, y: y, width: width, height: float32(40) * scale}, s32(float32(26) * scale));
    y += float32(52) * scale;
    Line(session, u64(77003), TextUntilNul(nativeSlice(model.status)), {x: x, y: y, width: width, height: model.status_height}, font);
    y += model.status_height;
    if (<Button session={session} props={{key: u64(77004), id: s32(77004), label: TextUntilNul(nativeSlice(model.primary)),
        bounds: {x: x, y: y, width: width, height: float32(48) * scale}, disabled: model.busy || !model.enabled,
        loading: model.busy}}/>) { S.TelegramViewAction("connect"); }
    y += float32(64) * scale;
    if (model.authorization_height > float32(0)) {
        Line(session, u64(77005), TextUntilNul(nativeSlice(model.authorization)), {x: x, y: y, width: width, height: model.authorization_height}, font);
        y += model.authorization_height;
    }
    if (model.review_height > float32(0)) {
        Line(session, u64(77006), TextUntilNul(nativeSlice(model.review)), {x: x, y: y, width: width, height: model.review_height}, font);
        y += model.review_height;
    }
    for (let index = s32(0); index < s32(3); index += s32(1)) {
        const label = index === s32(0) ? TextUntilNul(nativeSlice(model.approve))
        : index === s32(1) ? TextUntilNul(nativeSlice(model.cancel)) : TextUntilNul(nativeSlice(model.disconnect));
        if (label === "") { continue; }
        if (<Button session={session} props={{key: u64(77010) + u64(index), id: s32(77010) + index, label: label,
            bounds: {x: x, y: y, width: width, height: float32(48) * scale},
            disabled: model.busy || (index === s32(0) && model.review_height <= float32(0))}}/>) {
            S.TelegramViewAction(index === s32(0) ? "approve" : index === s32(1) ? "cancel" : "disconnect");
        }
        y += float32(60) * scale;
    }
    if (model.stars_current) {
        Line(session, u64(77013), TextUntilNul(nativeSlice(model.stars_disclosure)), {x: x, y: y, width: width, height: model.stars_height}, font);
        y += model.stars_height;
        // A retained activation belongs to the key used by the previous frame.
        // Adopting a changed review moves that key before this button draws.
        const ready = S.telegram_stars_rendered && !model.stars_busy;
        if (<Button session={session} props={{key: S.telegram_stars_key, id: s32(77014),
            label: TextUntilNul(nativeSlice(model.stars_label)), bounds: {x: x, y: y, width: width, height: float32(48) * scale},
            disabled: !ready}}/> && ready) {
            nativeSet(nativeRef(S.telegram_stars_pressed), true);
        }
    }
}

export function Telegram(navigation: boolean): boolean {
    if (!S.telegram_open) { return false; }
    if (!S.TelegramPrepare()) { return true; }
    const session = App.AppSession();
    const model = nativeRef(S.telegram_model);
    const scale = model.scale;
    const starsExtent = model.stars_current ? model.stars_height + float32(60) * scale : float32(0);
    const scroll = <Scroll session={session} props={{key: u64(77000), bounds: App.AppBounds(),
        content_height: s32(model.status_height + model.review_height + model.authorization_height +
            starsExtent + float32(380) * scale),
        scroll_offset: S.telegram_scroll, scale: scale}}
        children={(view: NativeScroll.ScrollResult): void => {
            Body(session, view, model, navigation);
        }}/>;
    nativeSet(nativeRef(S.telegram_scroll), scroll.scroll_offset);
    if (scroll.opened && model.stars_current) {
        nativeSet(nativeRef(S.telegram_stars_rendered), true);
        if (S.telegram_stars_pressed) { S.TelegramStarsCommit(); }
    } else { S.TelegramClearStarsReview(); }
    return true;
}
