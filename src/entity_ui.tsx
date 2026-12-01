import * as S from "entity";
import * as Model from "model";
import * as App from "kryon/app_context";
import { APP_FRAME } from "kryon/app_protocol";
import * as NativeScroll from "kryon/scroll";
import { Session } from "kryon/session";
import { ThemeOr } from "profile_theme";
import { Box } from "kryon/tsx/box";
import { Scroll } from "kryon/tsx/scroll";
import { Telegram } from "telegram_view_ui";
import { Leaderboard } from "leaderboard_view_ui";
import { Achievements } from "achievement_view_ui";
import { Auth } from "auth_view_ui";
import { Referrals } from "referral_view_ui";
import { AliasPage, AliasPurchaseModal } from "alias_view_ui";
import { FriendsPage } from "friends_page_ui";
import { AccountSummary, AccountActions, BackupOffer, BackupPage, ConfirmPage, LinkPage, SignInMethodsPage, SignInPage } from "account_ui";
import { AddNodePage, NodePage, NodesPage } from "nodes_ui";
import { DewShop } from "dew_shop_ui";
import { AppearanceControls, Profile } from "profile_ui";
import { PictureModal, PublicIdModal } from "profile_modal_ui";
import { Action, Muted, Paragraph, TextLine } from "ui_controls";

function AccountBody(session: Session, scale: float32, view: NativeScroll.ScrollResult, width: float32): void {
    nativeSet(nativeRef(S.management_scroll), view.scroll_offset);
    const x = view.content.x + (view.content.width - width) * float32(0.5);
    const top = view.content.y;
    let y = top + float32(16) * scale;
    const hostNavigation = nativeRef(S.state).host_navigation;
    if (!hostNavigation) {
        if (Action(session, s32(800), S.Label("entity.back", "Back"), {x: x, y: y, width: float32(84) * scale, height: float32(40) * scale})) {
            S.ManagementBack();
        }
        y += float32(56) * scale;
    }
    const page = S.management_page;
    if (page !== S.PAGE_FRIENDS || !hostNavigation) {
        TextLine(session, scale, u64(801), S.PageTitle(), x, y, width, s32(24));
        y += float32(52) * scale;
    }
    if (page === S.PAGE_IMPORT) { y = SignInPage(session, scale, x, y, width); }
    else if (page === S.PAGE_BACKUP) { y = BackupPage(session, scale, x, y, width); }
    else if (page === S.PAGE_SIGN_IN_METHODS) { y = SignInMethodsPage(session, scale, x, y, width); }
    else if (page === S.PAGE_LOGOUT || page === S.PAGE_CLEAR || page === S.PAGE_SWITCH) { y = ConfirmPage(session, scale, x, y, width, page); }
    else if (page === S.PAGE_LINK) { y = LinkPage(session, scale, x, y, width); }
    else if (page === S.PAGE_NODES) { y = NodesPage(session, scale, x, y, width); }
    else if (page === S.PAGE_NODE) { y = NodePage(session, scale, x, y, width); }
    else if (page === S.PAGE_ADD_NODE) { y = AddNodePage(session, scale, x, y, width); }
    else if (page === S.PAGE_ALIAS) { y = AliasPage(session, scale, x, y, width); }
    else if (page === S.PAGE_FRIENDS) { y = FriendsPage(session, scale, x, y, width); }
    else if (page === S.PAGE_APPEARANCE) {
        y = AppearanceControls(session, scale, x, y, width, Model.ENTITY_APPEARANCE | Model.ENTITY_ACCENT | Model.ENTITY_WIDGETS);
    } else {
        y = AccountSummary(session, scale, x, y, width);
        y = BackupOffer(session, scale, x, y, width);
        y = AccountActions(session, scale, x, y, width);
    }
    if (S.ManagementWaiting()) {
        Muted(session, scale, u64(841), S.Label("entity.working", "Working…"), x, y, width);
        y += float32(32) * scale;
    } else {
        const notice = S.NoticeText();
        if (notice !== "") {
            Paragraph(session, scale, u64(840), notice, x, y, width, float32(48));
            y += float32(56) * scale;
        }
    }
    nativeSet(nativeRef(S.account_height), y - top + float32(24) * scale);
}

function Account(session: Session, scale: float32): void {
    const area = App.AppBounds();
    let width = area.width - float32(40) * scale;
    if (width > float32(680) * scale) { width = float32(680) * scale; }
    if (width < float32(160) * scale) { return; }
    <Box session={session} props={{key: u64(2), bounds: area, fill: ThemeOr("canvas", u32(0x142724ff), u32(0xeef4f2ff))}}/>;
    const scroll = <Scroll session={session} props={{key: u64(1), bounds: area,
        content_height: s32(S.account_height), scroll_offset: S.management_scroll, scale: scale}}
        children={(view: NativeScroll.ScrollResult): void => { AccountBody(session, scale, view, width); }}/>;
    if (!scroll.opened) { nativeSet(nativeRef(S.management_scroll), scroll.scroll_offset); return; }
    App.AppKeyboard(S.FieldOf(s32(1)).focused || S.FieldOf(s32(2)).focused
        || S.FieldOf(s32(3)).focused || S.FieldOf(s32(4)).focused
        || S.FieldOf(s32(5)).focused || S.FieldOf(s32(7)).focused);
    PublicIdModal(session, scale);
    PictureModal(session, scale);
    AliasPurchaseModal(session, scale);
}

export function Frame(): void {
    S.PrepareEntityFrame();
    const session = App.AppSession();
    const requested = App.AppScale();
    const scale = requested > float32(0) ? requested : float32(1);
    if (S.auth_open) { Auth(session, scale); return; }
    const navigation = !nativeRef(S.state).host_navigation;
    if (Telegram(navigation) || Leaderboard(navigation) || Achievements(navigation)) { return; }
    S.ResumeProfileReferrals();
    if (S.referrals_open && S.management_page === s32(0)) { Referrals(); }
    else if (S.dew_page) { DewShop(session, scale); }
    else if (S.management_page !== s32(0)) { Account(session, scale); }
    else { Profile(session, scale); }
}

// The supported application entry owns frame composition; native code handles
// account messages, persistence and host actions through the same checked ABI.
export function main(): s64 {
    if (App.AppMode() === APP_FRAME) { Frame(); return s64(0); }
    return S.HandleMessage();
}
