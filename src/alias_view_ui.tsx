// The username page and its premium purchase dialog. The alias record, its
// quote requests and the payment intention stay native; this file only
// composes the checked Kryon widgets for the frame.
import * as S from "entity";
import * as App from "kryon/app_context";
import * as Alias from "alias_model";
import { Session } from "kryon/session";
import * as NativeScroll from "kryon/scroll";
import * as NativeModal from "kryon/modal";
import { TextAlign } from "kryon/text_align";
import { Box } from "kryon/tsx/box";
import { Scroll } from "kryon/tsx/scroll";
import { ResolvedModal } from "kryon/tsx/modal";

import { TextLine, Muted, Paragraph, WideButton, EditField } from "ui_controls";

// The username page: one field, the save/check rule and the premium offer.
export function AliasPage(session: Session, scale: float32, x: float32, y: float32,
    width: float32): float32 {
    let yy = y;
    EditField(session, scale, s32(3), S.Label("entity.alias", "Username"),
        {x: x, y: yy, width: width, height: float32(48) * scale}, s32(32));
    yy += float32(56) * scale;
    Muted(session, scale, u64(826), S.Label("entity.alias_rule", "4\u201332 lowercase letters, numbers or _"),
        x, yy, width, s32(13), TextAlign.TextAlignStart);
    yy += float32(36) * scale;
    if (S.AliasCurrentDisplayCase()) {
        const row = WideButton(session, scale, s32(827), S.Label("entity.save", "Save"), x, yy, width, true);
        yy = row.y;
        if (row.pressed) { S.Manage("alias", S.AliasDisplayText()); }
        return yy;
    }
    const alias = S.AliasNormalized();
    if (!nativeRef(S.management).alias_pricing) {
        const row = WideButton(session, scale, s32(827), S.Label("entity.save", "Save"), x, yy, width, true);
        yy = row.y;
        if (row.pressed) { S.Manage("alias", alias); }
        return yy;
    }
    if (alias !== S.AliasObserved()) { S.AliasSetObserved(alias); }
    S.AliasDelayTick();
    let busy = S.management_waiting > nativeRef(S.management).completed || nativeRef(S.management).busy;
    const valid = S.AliasValidText(alias);
    if (!S.alias_modal_open && valid && !busy && S.AliasDelay() === s32(0) && alias !== S.AliasRequested()) {
        S.AliasSetRequested(alias);
        S.Manage("alias_quote", alias);
        busy = S.management_waiting > nativeRef(S.management).completed;
    }
    if (nativeRef(S.management).alias_retry && S.AliasOfferKnown()) {
        Muted(session, scale, u64(828), S.Label("entity.alias_pending", "A username purchase needs a retry."),
            x, yy, width, s32(14), TextAlign.TextAlignStart);
        yy += float32(32) * scale;
        TextLine(session, scale, u64(829), S.AliasOfferAlias(), x, yy, width, s32(22));
        yy += float32(40) * scale;
        if (!busy) {
            const row = WideButton(session, scale, s32(827), S.Label("entity.alias_retry", "Review pending purchase"),
                x, yy, width, true);
            yy = row.y;
            if (row.pressed) { S.AliasRetryOffer(); }
        }
        return yy;
    }
    if (S.AliasOfferKnown() && S.AliasOfferAlias() === alias && valid && !busy) {
        if (S.AliasOfferOwned()) {
            const row = WideButton(session, scale, s32(827), S.Label("entity.done", "Done"), x, yy, width, true);
            yy = row.y;
            if (row.pressed) { S.ManagementBack(); }
        } else if (!S.AliasOfferAvailable()) {
            Muted(session, scale, u64(828), S.Label("entity.alias_taken", "That username is already taken."),
                x, yy, width, s32(14), TextAlign.TextAlignStart);
            yy += float32(36) * scale;
        } else if (S.AliasOfferUnits() > s64(0)) {
            Muted(session, scale, u64(828), S.Label("entity.alias_premium_available", "Premium username available"),
                x, yy, width, s32(14), TextAlign.TextAlignStart);
            yy += float32(32) * scale;
            TextLine(session, scale, u64(829), S.AliasDewText(S.AliasOfferUnits()), x, yy, width, s32(24));
            yy += float32(44) * scale;
            const row = WideButton(session, scale, s32(827), S.Label("entity.alias_buy", "Buy username"), x, yy, width, true);
            yy = row.y;
            if (row.pressed) { S.AliasPurchaseOfferNow(); }
        } else {
            Muted(session, scale, u64(828), S.Label("entity.alias_free", "Available for free"),
                x, yy, width, s32(14), TextAlign.TextAlignStart);
            yy += float32(36) * scale;
            const row = WideButton(session, scale, s32(827), S.Label("entity.save", "Save"), x, yy, width, true);
            yy = row.y;
            if (row.pressed) { S.Manage("alias", alias); }
        }
    } else if (!busy && valid) {
        const unsupported = S.AliasQuoteUnsupported();
        const row = WideButton(session, scale, s32(827),
            unsupported ? S.Label("entity.save", "Save") : S.Label("entity.alias_check", "Check availability"),
            x, yy, width, true);
        yy = row.y;
        if (row.pressed) {
            if (unsupported) { S.Manage("alias", alias); } else { S.Manage("alias_quote", alias); }
        }
    } else if (busy || (valid && S.AliasDelay() > s32(0))) {
        Muted(session, scale, u64(828), S.Label("entity.alias_checking", "Checking availability\u2026"),
            x, yy, width, s32(14), TextAlign.TextAlignStart);
        yy += float32(36) * scale;
    }
    return yy;
}

// The premium purchase dialog. Validity is re-checked natively each frame, so
// a stale dialog closes itself when the account, node or chosen name changes.
export function AliasPurchaseModal(session: Session, scale: float32): void {
    if (!S.alias_modal_open) { return; }
    if (!S.AliasModalValid()) { S.AliasModalClose(); return; }
    S.ProfileDewRead();
    const area = App.AppBounds();
    let width = area.width - float32(32) * scale;
    if (width > float32(520) * scale) { width = float32(520) * scale; }
    let height = area.height - float32(24) * scale;
    if (height > float32(420) * scale) { height = float32(420) * scale; }
    const frame = <ResolvedModal session={session} props={{key: u64(19600), id: s32(19600),
        title: S.Label("entity.alias_premium", "Premium username"),
        bounds: {x: area.x + (area.width - width) * float32(0.5),
            y: area.y + (area.height - height) * float32(0.5), width: width, height: height},
        scale: scale, has_right_action: true, right_label: S.Label("entity.cancel", "Cancel")}}
        children={(m: NativeModal.ModalFrameResult): void => {
            const scroll = <Scroll session={session} props={{key: u64(19601),
                bounds: m.layout.content, content_height: s32(float32(320) * scale),
                scroll_offset: S.alias_modal_scroll, scale: scale}}
                children={(view: NativeScroll.ScrollResult): void => {
                    let yy = view.content.y + float32(8) * scale;
                    const xx = view.content.x + float32(8) * scale;
                    const inner = view.content.width - float32(16) * scale;
                    TextLine(session, scale, u64(19602), S.AliasModalName(), xx, yy, inner, s32(24));
                    yy += float32(44) * scale;
                    TextLine(session, scale, u64(19603), S.AliasDewText(S.AliasModalUnits()), xx, yy, inner, s32(22));
                    yy += float32(40) * scale;
                    Paragraph(session, scale, u64(19604),
                        S.Label("entity.alias_once", "One-time purchase. Your current username changes only after the node confirms."),
                        xx, yy, inner, float32(60), s32(14));
                    yy += float32(72) * scale;
                    const busy = S.management_waiting > nativeRef(S.management).completed || nativeRef(S.management).busy;
                    const known = S.AliasDewKnown();
                    let action = Alias.AliasPaymentAction(known, S.AliasKnownBalance(), S.AliasModalUnits(),
                        nativeRef(S.management).alias_retry);
                    if (S.alias_modal_funds) { action = s32(2); }
                    if (known) {
                        Muted(session, scale, u64(19605), S.Label("profile_dew_title", "Dew balance"),
                            xx, yy, inner, s32(14), TextAlign.TextAlignStart);
                        yy += float32(28) * scale;
                        TextLine(session, scale, u64(19606), S.AliasDewText(S.AliasKnownBalance()), xx, yy, inner, s32(16));
                        yy += float32(36) * scale;
                    }
                    if (!busy && action === s32(2)) {
                        Paragraph(session, scale, u64(19607),
                            S.Label("entity.alias_insufficient", "Not enough Dew. Top up, then return to confirm the purchase."),
                            xx, yy, inner, float32(52), s32(14));
                        yy += float32(60) * scale;
                        if (S.dew_profile_top_up) {
                            const row = WideButton(session, scale, s32(19608), S.Label("profile_dew_topup", "Top up"),
                                xx, yy, inner, true);
                            yy = row.y;
                            if (row.pressed) { S.AliasTopUp(); }
                        }
                    } else if (!busy && (action === s32(1) || action === s32(3))) {
                        const row = WideButton(session, scale, s32(19608),
                            action === s32(3) ? S.Label("entity.retry", "Retry") : S.Label("entity.alias_buy", "Buy username"),
                            xx, yy, inner, true);
                        yy = row.y;
                        if (row.pressed) { S.AliasModalPurchase(); }
                    } else if (!busy) {
                        Muted(session, scale, u64(19607), S.Label("profile_dew_loading", "Checking Dew\u2026"),
                            xx, yy, inner, s32(14), TextAlign.TextAlignStart);
                        yy += float32(36) * scale;
                        const row = WideButton(session, scale, s32(19608), S.Label("entity.refresh", "Refresh"),
                            xx, yy, inner);
                        yy = row.y;
                        if (row.pressed) { S.AliasRefreshDew(); }
                    } else {
                        Muted(session, scale, u64(19607), S.Label("entity.working", "Working\u2026"),
                            xx, yy, inner, s32(14), TextAlign.TextAlignStart);
                    }
                }}/>;
            nativeSet(nativeRef(S.alias_modal_scroll), scroll.scroll_offset);
        }}/>;
    if (frame.dismissed || frame.right_clicked) { S.AliasModalClose(); }
    App.AppKeyboard(false);
}
