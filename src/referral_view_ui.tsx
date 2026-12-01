// Shared referral screen: composition and explicit input events live here;
// service parsing, native buffers and persistence stay in referral_view.zi.
import * as S from "entity";
import * as App from "kryon/app_context";
import { ReferralToken } from "referral_model";
import { ThemeOr } from "profile_theme";
import { Session } from "kryon/session";
import { Rectangle } from "kryon/geometry";
import * as NativeScroll from "kryon/scroll";
import { Box } from "kryon/tsx/box";
import { Scroll } from "kryon/tsx/scroll";

import { TextLine, Paragraph, WideButton, EditField } from "ui_controls";

function EditCode(session: Session, scale: float32, bounds: Rectangle): void {
    const result = EditField(session, scale, s32(7), S.Label("referral.code", "Invite code"), bounds, s32(128));
    if (result.changed) {
        nativeSet(nativeRef(S.referral_confirm), false);
        S.ReferralPersistCode();
    }
}

function Body(session: Session, scale: float32, view: NativeScroll.ScrollResult, busy: boolean): void {
    let width = view.content.width - float32(32) * scale;
    if (width > float32(600) * scale) { width = float32(600) * scale; }
    const x = view.content.x + (view.content.width - width) * float32(0.5);
    let y = view.content.y + float32(16) * scale;
    if (!nativeRef(S.state).host_navigation) {
        const row = WideButton(session, scale, s32(78002), S.Label("entity.back", "Back"), x, y, width);
        y = row.y;
        if (row.pressed) { nativeSet(nativeRef(S.referrals_open), false); }
    }
    TextLine(session, scale, u64(78003), S.Label("referral.title", "My referrals"), x, y, width, s32(26));
    y += float32(48) * scale;
    Paragraph(session, scale, u64(78004), S.Label("referral.terms", "Invite unlimited friends. Earn 5% in Dew on their paid purchases. Each friend gets 20 Dew immediately when they accept."), x, y, width, float32(100));
    y += float32(108) * scale;
    if (S.ReferralError() === "wrong_node") {
        Paragraph(session, scale, u64(78031), S.Label("referral.issuer", "Referrals require the account’s node to be https://api.waozi.xyz. Change the node in Profile to continue."), x, y, width, float32(110));
        nativeSet(nativeRef(S.referral_ui_height), y - view.content.y + float32(160) * scale);
        return;
    }
    if (S.ReferralPendingCode() !== "") {
        TextLine(session, scale, u64(78028), S.Label("referral.pending", "Pending invitation"), x, y, width);
        y += float32(28) * scale;
        TextLine(session, scale, u64(78029), S.ReferralPendingCode(), x, y, width);
        y += float32(36) * scale;
    }
    if (!S.ReferralHasOwner()) {
        const row = WideButton(session, scale, s32(78005), S.Label("referral.signin", "Sign in to accept or invite"), x, y, width, true);
        y = row.y;
        if (row.pressed) {
            nativeSet(nativeRef(S.referrals_open), false);
            nativeSet(nativeRef(S.referrals_resume), true);
            S.ManagementHome(S.PAGE_ACCOUNT);
        }
    } else {
        if (S.referral_ui_gift) {
            Paragraph(session, scale, u64(78006), S.Label("referral.success", "Accepted — your 20 Dew welcome gift is credited."), x, y, width, float32(70));
            y += float32(78) * scale;
        }
        if (S.ReferralError() !== "") {
            Paragraph(session, scale, u64(78007), S.Label("referral.error", "Could not complete this request. Check the code and connection, then retry. Your account can have only one referrer."), x, y, width, float32(100));
            y += float32(108) * scale;
        }
        if (busy) {
            TextLine(session, scale, u64(78008), S.Label("entity.working", "Working…"), x, y, width);
            y += float32(36) * scale;
        }
        if (!busy) {
            const row = WideButton(session, scale, s32(78009), S.Label("entity.refresh", "Refresh"), x, y, width);
            y = row.y;
            if (row.pressed) {
                nativeSet(nativeRef(S.referral_ui_asked), false);
                nativeSet(nativeRef(S.referral_ui_list_asked), false);
            }
        }
        const me = nativeRef(S.referral_ui_me);
        if (me.known) {
            TextLine(session, scale, u64(78010), S.ReferralInviteCode(), x, y, width, s32(22));
            y += float32(40) * scale;
            const codeRow = WideButton(session, scale, s32(78011), S.Label("referral.copy_code", "Copy invite code"), x, y, width);
            y = codeRow.y;
            if (codeRow.pressed) { App.ClipboardCopy(S.ReferralInviteCode(), s32(0)); }
            const linkRow = WideButton(session, scale, s32(78012), S.Label("referral.share", "Copy invite link"), x, y, width);
            y = linkRow.y;
            if (linkRow.pressed) { App.ClipboardCopy(S.ReferralShareUrl(), s32(0)); }
            TextLine(session, scale, u64(78013), S.Label("referral.earned", "Total earned"), x, y, width);
            y += float32(28) * scale;
            TextLine(session, scale, u64(78014), S.ReferralDewText(me.earned), x, y, width);
            y += float32(36) * scale;
            if (me.reversed > s64(0) || me.offset > s64(0)) {
                TextLine(session, scale, u64(78015), S.Label("referral.adjustments", "Refund adjustments / pending offset"), x, y, width);
                y += float32(28) * scale;
                TextLine(session, scale, u64(78016), S.ReferralDewText(me.reversed), x, y, width);
                y += float32(28) * scale;
                TextLine(session, scale, u64(78017), S.ReferralDewText(me.offset), x, y, width);
                y += float32(36) * scale;
            }
        }
        if (S.ReferralHasReferrer() || S.referral_ui_gift) {
            TextLine(session, scale, u64(78018), S.Label("referral.bound", "Your account already has a referrer."), x, y, width);
            y += float32(40) * scale;
        } else if (!S.ReferralCanClaim()) {
            Paragraph(session, scale, u64(78019), S.Label("referral.store", "Referral acceptance is unavailable in this edition."), x, y, width, float32(70));
            y += float32(78) * scale;
        } else if (!busy) {
            EditCode(session, scale, {x: x, y: y, width: width, height: float32(48) * scale});
            y += float32(56) * scale;
            if (S.referral_confirm) {
                TextLine(session, scale, u64(78020), S.ReferralPendingCode(), x, y, width);
                y += float32(32) * scale;
                Paragraph(session, scale, u64(78021), S.Label("referral.confirm", "Accept this code's referrer permanently? They will see your public name or ID and acceptance date. You can have only one referrer."), x, y, width, float32(110));
                y += float32(118) * scale;
                const acceptRow = WideButton(session, scale, s32(78022), S.Label("referral.accept", "Confirm referrer and receive 20 Dew"), x, y, width, true);
                y = acceptRow.y;
                if (acceptRow.pressed) {
                    S.ReferralCommand("claim", S.ReferralPendingCode());
                    nativeSet(nativeRef(S.referral_confirm), false);
                }
                const cancelRow = WideButton(session, scale, s32(78023), S.Label("entity.cancel", "Cancel"), x, y, width);
                y = cancelRow.y;
                if (cancelRow.pressed) { nativeSet(nativeRef(S.referral_confirm), false); }
            } else if (ReferralToken(S.ReferralPendingCode())) {
                const row = WideButton(session, scale, s32(78024), S.Label("referral.review", "Review invitation"), x, y, width, true);
                y = row.y;
                if (row.pressed) { nativeSet(nativeRef(S.referral_confirm), true); }
            }
        }
        y += float32(16) * scale;
        TextLine(session, scale, u64(78025), S.Label("referral.accepted", "Who accepted"), x, y, width, s32(22));
        y += float32(40) * scale;
        if (nativeRef(S.referral_ui_page).count === s32(0)) {
            TextLine(session, scale, u64(78026), S.Label("referral.empty", "No accepted invitations yet."), x, y, width);
            y += float32(36) * scale;
        }
        for (let i = s32(0); i < nativeRef(S.referral_ui_page).count; i += s32(1)) {
            Paragraph(session, scale, u64(s32(78100) + i * s32(2)), S.ReferralPersonName(i), x, y, width, float32(56));
            y += float32(60) * scale;
            TextLine(session, scale, u64(s32(78101) + i * s32(2)), S.ReferralPersonDate(i), x, y, width, s32(13));
            y += float32(36) * scale;
        }
        if (!busy && S.ReferralNextCursor() !== "") {
            const row = WideButton(session, scale, s32(78027), S.Label("referral.next", "Next page"), x, y, width);
            y = row.y;
            if (row.pressed) { S.ReferralCommand("accepted", "", S.ReferralNextCursor()); }
        }
    }
    nativeSet(nativeRef(S.referral_ui_height), y - view.content.y + float32(40) * scale);
}

export function Referrals(): void {
    const session = App.AppSession();
    let scale = App.AppScale();
    if (scale <= float32(0)) { scale = float32(1); }
    S.ReferralRead();
    const busy = S.ReferralBusy();
    const area = App.AppBounds();
    <Box session={session} props={{key: u64(78000), bounds: area,
        fill: ThemeOr("canvas", u32(0x142724ff), u32(0xeef4f2ff))}}/>;
    const scroll = <Scroll session={session} props={{key: u64(78001), bounds: area,
        content_height: s32(S.referral_ui_height > float32(0) ? S.referral_ui_height : float32(1200) * scale),
        scroll_offset: S.referral_ui_scroll}}
        children={(view: NativeScroll.ScrollResult): void => {
            nativeSet(nativeRef(S.referral_ui_scroll), view.scroll_offset);
            Body(session, scale, view, busy);
        }}/>;
    nativeSet(nativeRef(S.referral_ui_scroll), scroll.scroll_offset);
}
