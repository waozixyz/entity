import * as S from "entity";
import { REFERRAL_SERVICE } from "referral_model";
import { LEADERBOARD_SERVICE } from "leaderboard_model";
import * as Model from "model";
import * as App from "kryon/app_context";
import * as NativeScroll from "kryon/scroll";
import * as NativeText from "kryon/text";
import { Session } from "kryon/session";
import { TextAlign } from "kryon/text_align";
import { ColorFromPacked } from "kryon/drawing_props";
import { ThemeOr } from "profile_theme";
import { Box } from "kryon/tsx/box";
import { Button } from "kryon/tsx/button";
import { Scroll } from "kryon/tsx/scroll";
import { SvgIcon } from "kryon/tsx/svg_icon";
import { Text } from "kryon/tsx/text";
import { TextUntilNul } from "std/text_buffer";
import { AccountSummary, BackupOffer, AccountActions } from "account_ui";
import { PublicIdModal, PictureModal, ProfilePicture } from "profile_modal_ui";
import { Action, ListRow, TextLine, Paragraph } from "ui_controls";
import { ProfileDewBalance } from "dew_shop_ui";

export function AppearanceControls(session: Session, scale: float32, x: float32, y: float32, width: float32, controls: s32): float32 {
    if ((controls & Model.ENTITY_APPEARANCE) !== s32(0)) {
        TextLine(session, scale, u64(30), S.Label("entity.appearance", "Appearance"), x, y, width, s32(20));
        y += float32(36) * scale;
        const third = (width - float32(16) * scale) / float32(3);
        for (let index = s32(0); index < s32(3); index += s32(1)) {
            const label = index === s32(0) ? S.Label("entity.system", "System")
                : index === s32(1) ? S.Label("entity.light", "Light") : S.Label("entity.dark", "Dark");
            if (Action(session, s32(50) + index, label, {x: x + float32(index) * (third + float32(8) * scale),
                y: y, width: third, height: float32(40) * scale}, nativeRef(S.state).theme === index)) { S.SetProfileTheme(index); }
        }
        y += float32(64) * scale;
    }
    if ((controls & Model.ENTITY_ACCENT) !== s32(0)) {
        TextLine(session, scale, u64(31), S.Label("entity.accent", "Accent"), x, y, width, s32(20));
        y += float32(36) * scale;
        const size = (width - float32(56) * scale) / float32(8);
        const step = size + float32(8) * scale;
        const palette: [u32, u32, u32, u32, u32, u32, u32, u32, u32, u32, u32, u32, u32, u32, u32, u32] = [
            u32(0x7355d9ff), u32(0x2563ebff), u32(0x059669ff), u32(0xdb2777ff),
            u32(0xd97706ff), u32(0x0891b2ff), u32(0xdc2626ff), u32(0x7c3aedff),
            u32(0x4f46e5ff), u32(0x0d9488ff), u32(0x65a30dff), u32(0xc026d3ff),
            u32(0xea580cff), u32(0x0284c7ff), u32(0x9333eaff), u32(0x475569ff)];
        const colors = nativeSlice(palette);
        for (let index = s32(0); index < s32(16); index += s32(1)) {
            const id = s32(300) + index;
            if (<Button session={session} props={{key: u64(id), id: id,
                bounds: {x: x + float32(index % s32(8)) * step, y: y + float32(index / s32(8)) * step, width: size, height: size},
                label: S.Label("entity.accent", "Accent"), icon_only: true, swatch: true, swatch_color: ColorFromPacked(colors[index]),
                selected: nativeRef(S.state).accent === index}}/>) { S.SetProfileAccent(index); }
        }
        y += float32(2) * step + float32(16) * scale;
    }
    return y;
}

export function ProfileActivity(session: Session, scale: float32, x: float32, y: float32, width: float32, draw: boolean): float32 {
    const count = S.activity_count;
    let height = count > s32(0) ? float32(112) * scale : float32(0);
    if (draw && count > s32(0)) {
        const gap = float32(8) * scale;
        const tile = (width - gap * float32(count - s32(1))) / float32(count);
        for (let index = s32(0); index < count; index += s32(1)) {
            const stat = S.ActivityStatAt(index);
            const left = x + float32(index) * (tile + gap);
            const center = left + tile * float32(0.5);
            <Box session={session} props={{key: u64(s32(1200) + index), bounds: {x: left, y: y, width: tile, height: height},
                fill: S.Darken(ThemeOr("canvas", u32(0x142724ff), u32(0xeef4f2ff)), s32(7)), radius: float32(12) * scale}}/>;
            const shape = S.ActivityShape(TextUntilNul(nativeSlice(stat.icon)));
            if (shape !== "") {
                <Box session={session} props={{key: u64(s32(1210) + index),
                    bounds: {x: center - float32(17) * scale, y: y + float32(9) * scale, width: float32(34) * scale, height: float32(34) * scale},
                    fill: ThemeOr("accent", u32(0x49a68eff), u32(0x298a71ff)), radius: float32(17) * scale}}/>;
                <SvgIcon session={session} props={{shape: shape, color: ColorFromPacked(u32(0xffffffff)),
                    bounds: {x: center - float32(9) * scale, y: y + float32(17) * scale, width: float32(18) * scale, height: float32(18) * scale}}}/>;
            }
            <Text session={session} props={{key: u64(s32(1220) + index), text: TextUntilNul(nativeSlice(stat.label)),
                bounds: {x: left + float32(4) * scale, y: y + float32(50) * scale, width: tile - float32(8) * scale, height: float32(22) * scale},
                size: s32(float32(13) * scale), align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
            <Text session={session} props={{key: u64(s32(1230) + index), text: TextUntilNul(nativeSlice(stat.value)),
                bounds: {x: left + float32(4) * scale, y: y + float32(74) * scale, width: tile - float32(8) * scale, height: float32(30) * scale},
                size: s32(float32(22) * scale), align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
        }
    }
    if (count > s32(0)) { height += float32(16) * scale; }
    const items = nativeRef(S.activity_items).count;
    if (items > s32(0)) {
        const title = S.ActivityItemsTitle();
        if (title !== "") {
            if (draw) { TextLine(session, scale, u64(1240), title, x, y + height, width, s32(18)); }
            height += float32(34) * scale;
        }
        for (let index = s32(0); index < items; index += s32(1)) {
            if (draw) {
                const item = S.ActivityItemAt(index);
                const top = y + height;
                const color = item.color !== u32(0) ? ColorFromPacked(item.color) : ThemeOr("accent", u32(0x49a68eff), u32(0x298a71ff));
                const key = u64(s32(127000) + index * s32(3));
                <Box session={session} props={{key: key,
                    bounds: {x: x, y: top + float32(4) * scale, width: float32(36) * scale, height: float32(36) * scale},
                    fill: color, radius: float32(18) * scale}}/>;
                const shape = TextUntilNul(nativeSlice(item.shape));
                <SvgIcon session={session} props={{shape: shape === "" ? "S1.8rr:M5 12L10 17L19 7" : shape, color: ColorFromPacked(u32(0xffffffff)),
                    bounds: {x: x + float32(8) * scale, y: top + float32(12) * scale, width: float32(20) * scale, height: float32(20) * scale}}}/>;
                <Text session={session} props={{key: key + u64(1), text: TextUntilNul(nativeSlice(item.label)),
                    bounds: {x: x + float32(48) * scale, y: top + float32(10) * scale, width: width - float32(48) * scale, height: float32(26) * scale},
                    size: s32(float32(16) * scale), wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
            }
            height += float32(48) * scale;
        }
        height += float32(8) * scale;
    }
    return height;
}

function ExtensionRows(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    for (let index = s32(0); index < nativeRef(S.state).extension_count; index += s32(1)) {
        const entry = S.ProfileExtensionAt(index);
        const route = TextUntilNul(nativeSlice(entry.id));
        if ((nativeRef(S.management).available && route === "account") || (route === "dew" && App.AppSupports("entity.dew"))
            || route === "leaderboard") { continue; }
        const row = ListRow(session, scale, s32(500) + index, TextUntilNul(nativeSlice(entry.label)), "", x, y, width,
            s32(0), S.ExtensionShape(route), TextUntilNul(nativeSlice(entry.summary)));
        y = row.y;
        if (row.pressed && S.Save()) { S.OpenExtensionRoute(route); }
    }
    return y + float32(16) * scale;
}

function ProfileBody(session: Session, scale: float32, view: NativeScroll.ScrollResult, width: float32,
    inlineDew: boolean, inlineActivity: boolean): void {
    nativeSet(nativeRef(S.scroll_offset), view.scroll_offset);
    const x = view.content.x + (view.content.width - width) * float32(0.5);
    const top = view.content.y;
    let y = top + float32(24) * scale;
    if (!nativeRef(S.state).host_navigation) {
        TextLine(session, scale, u64(5), S.Label("entity.title", "Your profile"), x, y, width, s32(30));
        y += float32(44) * scale;
    }
    const center = x + width * float32(0.5);
    <Box session={session} props={{key: u64(6),
        bounds: {x: center - float32(44) * scale, y: y, width: float32(88) * scale, height: float32(88) * scale},
        radius: float32(44) * scale, fill: ThemeOr("surface", u32(0x2a4540ff), u32(0xeaf1eaff))}}/>;
    ProfilePicture(session, s32(9), {x: center - float32(40) * scale, y: y + float32(4) * scale, width: float32(80) * scale, height: float32(80) * scale});
    y += float32(96) * scale;
    if (nativeRef(S.management).available) {
        y = AccountSummary(session, scale, x, y, width);
        y = BackupOffer(session, scale, x, y, width);
    }
    if (App.AppSupports(REFERRAL_SERVICE)) {
        const row = ListRow(session, scale, s32(78030), S.Label("referral.title", "My referrals"), "", x, y, width);
        y = row.y;
        if (row.pressed) { S.OpenProfileReferrals(); }
    }
    if (inlineDew && S.dew_profile_available) { y += ProfileDewBalance(session, scale, x, y, width); }
    if (inlineActivity) { y += ProfileActivity(session, scale, x, y, width, true); }
    if ((nativeRef(S.state).controls & Model.ENTITY_NODES) !== s32(0)) {
        const row = ListRow(session, scale, s32(704), S.Label("entity.nodes", "Nodes"), S.NodesSummary(), x, y, width);
        y = row.y;
        if (row.pressed) { S.OpenManagement(S.PAGE_NODES); }
    }
    if (App.AppSupports("entity.friends") && (nativeRef(S.state).profile_sections & Model.PROFILE_FRIENDS) !== s32(0)) {
        const row = ListRow(session, scale, s32(551), S.Label("profile_friends_title", "Friends"), "", x, y, width);
        y = row.y;
        if (row.pressed) { S.OpenManagement(S.PAGE_FRIENDS); }
    }
    if (App.AppSupports(LEADERBOARD_SERVICE) && (nativeRef(S.state).profile_sections & Model.PROFILE_LEADERBOARD) !== s32(0)) {
        const row = ListRow(session, scale, s32(550), S.Label("leaderboard_title", "Leaderboard"), "", x, y, width);
        y = row.y;
        if (row.pressed) { S.OpenExtensionRoute("leaderboard"); }
    }
    y = ExtensionRows(session, scale, x, y, width);
    if (nativeRef(S.management).available) { y = AccountActions(session, scale, x, y, width); }
    const notice = S.NoticeText();
    if (notice !== "") {
        Paragraph(session, scale, u64(22), notice, x, y, width, float32(40), s32(13));
        y += float32(48) * scale;
    }
    y = AppearanceControls(session, scale, x, y, width, nativeRef(S.state).controls);
    nativeSet(nativeRef(S.profile_height), y - top + float32(24) * scale);
}

export function Profile(session: Session, scale: float32): void {
    const area = App.AppBounds();
    let width = area.width - float32(40) * scale;
    if (width > float32(680) * scale) { width = float32(680) * scale; }
    if (width < float32(160) * scale) { return; }
    const inlineDew = App.AppSupports("entity.dew") && (nativeRef(S.state).profile_sections & Model.PROFILE_DEW) !== s32(0);
    if (inlineDew) { S.ProfileDewRead(); }
    const inlineActivity = App.AppSupports("entity.activity");
    if (inlineActivity) { S.ProfileActivityRead(); }
    <Box session={session} props={{key: u64(2), bounds: area, fill: ThemeOr("canvas", u32(0x142724ff), u32(0xeef4f2ff))}}/>;
    const scroll = <Scroll session={session} props={{key: u64(1), bounds: area,
        content_height: s32(S.profile_height), scroll_offset: S.scroll_offset, scale: scale}}
        children={(view: NativeScroll.ScrollResult): void => { ProfileBody(session, scale, view, width, inlineDew, inlineActivity); }}/>;
    if (!scroll.opened) { nativeSet(nativeRef(S.scroll_offset), scroll.scroll_offset); return; }
    App.AppKeyboard(S.FieldOf(s32(0)).focused || S.FieldOf(s32(1)).focused);
    PublicIdModal(session, scale);
    PictureModal(session, scale);
}
