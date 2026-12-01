// The account-required gate: one centered card with the sign-in choices or
// the key-file/password form. State, actions and translations stay native;
// this file only composes the checked Kryon widgets for the frame.
import * as S from "entity";
import * as App from "kryon/app_context";
import * as Theme from "profile_theme";
import * as Management from "management";
import { Session } from "kryon/session";
import { Rectangle } from "kryon/geometry";
import * as NativeScroll from "kryon/scroll";
import { TextAlign } from "kryon/text_align";
import { ButtonEmphasis } from "kryon/control_props";
import { Box } from "kryon/tsx/box";
import { Button } from "kryon/tsx/button";
import { Scroll } from "kryon/tsx/scroll";

import { TextLine, Muted, Paragraph, WideButton, EditField } from "ui_controls";

// The sign-in form: the account field unless a backup password is asked for,
// then the password and its submit row, then the other ways in.
function AuthSignInPanel(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    const backup = nativeRef(S.management).password_needed;
    const online = S.CanManage(Management.ManagementOperation("sign_in_online"));
    let yy = y;
    if (!backup && online) {
        EditField(session, scale, s32(7), S.Label("entity.sign_in_account", "Username or public ID"),
            {x: x, y: yy, width: width, height: float32(48) * scale}, s32(70));
        yy += float32(56) * scale;
    }
    if (backup || online) {
        const submitted = EditField(session, scale, s32(4), S.Label("entity.password", "Password"),
            {x: x, y: yy, width: width, height: float32(48) * scale}, s32(160), true);
        yy += float32(56) * scale;
        const row = WideButton(session, scale, backup ? s32(844) : s32(8805),
            S.Label("entity.sign_in", "Sign in"), x, yy, width, true);
        yy = row.y;
        if (row.pressed || (submitted.finished && App.AppFieldInput().commit)) {
            if (backup) { S.SubmitBackupPassword(); }
            else { S.SubmitOnlinePassword(); }
        }
    }
    if (backup) {
        const row = WideButton(session, scale, s32(845),
            S.Label("entity.different_key_file", "Use another key file"), x, yy, width);
        yy = row.y;
        if (row.pressed) { S.Manage("import_cancel"); }
    } else {
        if (S.CanManage(Management.ACCOUNT_IMPORT)) {
            const row = WideButton(session, scale, s32(805),
                S.Label("entity.choose_key_file", "Choose key file"), x, yy, width);
            yy = row.y;
            if (row.pressed) { S.Manage("import"); }
        } else if (S.CanManage(Management.ACCOUNT_PASTE)) {
            const row = WideButton(session, scale, s32(804),
                S.Label("entity.paste_backup", "Paste backup"), x, yy, width);
            yy = row.y;
            if (row.pressed) { S.Manage("import_paste"); }
        } else if (S.CanManage(Management.ACCOUNT_DRIVE)) {
            const row = WideButton(session, scale, s32(849), "Google Drive", x, yy, width);
            yy = row.y;
            if (row.pressed) { S.Manage("drive_import"); }
        }
        if (S.CanManage(Management.ACCOUNT_PASSKEY)) {
            const row = WideButton(session, scale, s32(8830),
                S.Label("entity.passkey_sign_in", "Sign in with a passkey"), x, yy, width);
            yy = row.y;
            if (row.pressed) { S.Manage("passkey_sign_in"); }
        }
    }
    return yy;
}

// The card's content inside the scroll scope: back button, title, choices or
// the sign-in form, then progress or the failure notice.
function AuthBody(session: Session, scale: float32, view: NativeScroll.ScrollResult,
    width: float32): void {
    let busy = S.management_waiting > nativeRef(S.management).completed;
    const x = view.content.x + float32(20) * scale;
    let y = view.content.y + float32(14) * scale;
    const inner = width - float32(40) * scale;
    const title = S.auth_sign_in ? S.Label("entity.sign_in", "Sign in") : S.Label("entity.account", "Account");
    if (S.auth_sign_in && !busy) {
        if (<Button session={session} props={{key: u64(800), id: s32(800), label: S.Label("entity.back", "Back"),
            bounds: {x: x, y: y - float32(5) * scale, width: float32(44) * scale, height: float32(42) * scale},
            icon_only: true, icon_shape: "S1.8rr:M19 12H5M11 6L5 12L11 18",
            emphasis: ButtonEmphasis.ButtonEmphasisGhost}}/>) { S.AuthBack(); }
        TextLine(session, scale, u64(20482), title, x + float32(52) * scale, y, inner - float32(52) * scale, s32(24));
    } else {
        TextLine(session, scale, u64(20482), title, x, y, inner, s32(24));
    }
    y += float32(44) * scale;
    if (!busy && nativeRef(S.management).available && !nativeRef(S.management).account) {
        if (S.auth_sign_in) {
            y = AuthSignInPanel(session, scale, x, y, inner);
        } else {
            const canSignIn = S.CanManage(Management.ManagementOperation("import_cancel") | Management.ACCOUNT_PASSKEY);
            if (canSignIn) {
                const row = WideButton(session, scale, s32(821), S.Label("entity.sign_in", "Sign in"), x, y, inner, true);
                if (row.pressed) { S.AuthSignInOpen(); }
                y = row.y;
            }
            if (S.CanManage(Management.ACCOUNT_CREATE)) {
                const row = WideButton(session, scale, s32(820), S.Label("entity.create_account", "Create account"), x, y, inner);
                if (row.pressed) { S.Manage("create"); }
                y = row.y;
            }
        }
    } else if (!nativeRef(S.management).available) {
        Paragraph(session, scale, u64(20483), S.Label("entity.action_error", "Could not start this action"),
            x, y, inner, float32(42), s32(14));
    }
    busy = S.management_waiting > nativeRef(S.management).completed;
    if (busy) {
        Muted(session, scale, u64(20484), S.AuthProgress(), x, y, inner, s32(14), TextAlign.TextAlignStart);
    } else if (S.NoticeText() !== "" && !nativeRef(S.management).account) {
        Paragraph(session, scale, u64(20484), S.AuthError(), x, y, inner, float32(52), s32(14));
    }
}

// The auth gate frame. Sizes match the previous native screen exactly.
export function Auth(session: Session, scale: float32): void {
    const area = App.AppBounds();
    let width = area.width - float32(24) * scale;
    if (width > float32(460) * scale) { width = float32(460) * scale; }
    let height = float32(194) * scale;
    if (S.auth_sign_in) {
        height = float32(134) * scale;
        if (nativeRef(S.management).password_needed) {
            height += float32(176) * scale;
        } else {
            if (S.CanManage(Management.ManagementOperation("sign_in_online"))) { height += float32(172) * scale; }
            if (S.CanManage(Management.ACCOUNT_IMPORT | Management.ACCOUNT_PASTE | Management.ACCOUNT_DRIVE)) { height += float32(60) * scale; }
            if (S.CanManage(Management.ACCOUNT_PASSKEY)) { height += float32(60) * scale; }
        }
    }
    let busy = S.management_waiting > nativeRef(S.management).completed;
    height += float32(52) * scale;
    if (busy) { height = float32(132) * scale; }
    let panelHeight = height;
    if (panelHeight > area.height - float32(16) * scale) { panelHeight = area.height - float32(16) * scale; }
    if (panelHeight <= float32(0) || width <= float32(48) * scale) { App.AppKeyboard(false); return; }
    const panel: Rectangle = {x: area.x + (area.width - width) * float32(0.5),
        y: area.y + (area.height - panelHeight) * float32(0.5), width: width, height: panelHeight};
    <Box session={session} props={{key: u64(20480), bounds: panel, radius: float32(16) * scale,
        fill: Theme.ThemeOr("surface", u32(0x1c3330ff), u32(0xffffffff)),
        border: Theme.ThemeOr("border", u32(0x34514aff), u32(0xdde7e3ff))}}/>;
    const scroll = <Scroll session={session} props={{key: u64(20481), bounds: panel,
        content_height: s32(height), scroll_offset: S.auth_scroll, scale: scale}}
        children={(view: NativeScroll.ScrollResult): void => {
            AuthBody(session, scale, view, width);
        }}/>;
    nativeSet(nativeRef(S.auth_scroll), scroll.scroll_offset);
    if (!scroll.opened) { App.AppKeyboard(false); return; }
    busy = S.management_waiting > nativeRef(S.management).completed;
    App.AppKeyboard(!busy && S.auth_sign_in
            && (S.FieldOf(s32(4)).focused || S.FieldOf(s32(7)).focused));
}
