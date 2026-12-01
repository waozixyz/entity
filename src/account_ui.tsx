import * as S from "entity";
import * as M from "management";
import * as NativeText from "kryon/text";
import { TextAlign } from "kryon/text_align";
import { SemanticKind } from "kryon/semantic";
import { TextHeight } from "kryon/text_measure";
import { Session } from "kryon/session";
import { ThemeOr } from "profile_theme";
import { ButtonTone, ButtonEmphasis } from "kryon/control_props";
import { Box } from "kryon/tsx/box";
import { Button } from "kryon/tsx/button";
import { SvgIcon } from "kryon/tsx/svg_icon";
import { Text } from "kryon/tsx/text";
import { Toggle } from "kryon/tsx/toggle";
import { Choices } from "sign_in_choices_ui";
import { ConnectionCode, PublicIdLine } from "profile_modal_ui";
import { TextLine, Muted, Paragraph, WideButton, EditField, ListRow } from "ui_controls";

export function AccountSummary(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    if (nativeRef(S.management).account) {
        PublicIdLine(session, scale, s32(705), {x: x, y: y, width: width, height: float32(44) * scale});
        y += float32(56) * scale;
        if (S.CanManage(M.ACCOUNT_CONTINUE)) {
            const row = ListRow(session, scale, s32(8801), S.ContinueLabel(), "", x, y, width);
            y = row.y;
            if (row.pressed) { S.Manage("continue"); }
        }
        return y;
    }
    const padding = float32(16) * scale;
    let count = s32(0);
    if (S.CanManage(M.ACCOUNT_CREATE)) { count += s32(1); }
    if (S.CanManage(M.ACCOUNT_IMPORT) || S.CanManage(M.ACCOUNT_PASTE) || S.CanManage(M.ACCOUNT_DRIVE)) { count += s32(1); }
    if (S.CanManage(M.ACCOUNT_LINK)) { count += s32(1); }
    if (S.CanManage(M.ACCOUNT_CONTINUE)) { count += s32(1); }
    const height = padding * float32(2) + (float32(44) + float32(count) * float32(68)) * scale;
    <Box session={session} props={{key: u64(703), bounds: {x: x, y: y, width: width, height: height},
        fill: ThemeOr("surface", u32(0x1c3330ff), u32(0xffffffff)),
        border: ThemeOr("border", u32(0x34514aff), u32(0xdde7e3ff)), radius: float32(16) * scale}}/>;
    const inner = x + padding;
    const top = y + padding;
    const innerWidth = width - padding * float32(2);
    TextLine(session, scale, u64(700), S.Label("entity.account", "Account"), inner, top, innerWidth, s32(18));
    Muted(session, scale, u64(701), S.Label("entity.signed_out", "Not signed in"), inner, top + float32(28) * scale, innerWidth);
    Choices(session, scale, inner, top + float32(56) * scale, innerWidth);
    return y + height + float32(12) * scale;
}

export function AccountActions(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    if (!nativeRef(S.management).account) { return y; }
    if (S.CanManage(M.ACCOUNT_SYNC)) {
        const label = S.Label("entity.sync", "Sync");
        <SvgIcon session={session} props={{shape: S.SYNC_SHAPE, color: ThemeOr("text", u32(0xe5eef3ff), u32(0x203b4bff)),
            bounds: {x: x + float32(4) * scale, y: y + float32(16) * scale, width: float32(24) * scale, height: float32(24) * scale}}}/>;
        TextLine(session, scale, u64(815), label, x + float32(44) * scale, y + float32(16) * scale, width - float32(120) * scale);
        const result = <Toggle session={session} props={{key: u64(816), id: s32(816),
            bounds: {x: x + width - float32(64) * scale, y: y + float32(10) * scale, width: float32(64) * scale, height: float32(40) * scale},
            label: label, value: nativeRef(S.management).enabled, disabled: S.ManagementWaiting()}}/>;
        if (result.changed) { S.Manage("set_sync", "", "", result.value ? s32(1) : s32(0)); }
        <Box session={session} props={{key: u64(36815), bounds: {x: x + float32(44) * scale, y: y + float32(60) * scale,
            width: width - float32(44) * scale, height: float32(1)}, fill: ThemeOr("border", u32(0x34514aff), u32(0xdde7e3ff))}}/>;
        y += float32(68) * scale;
        if (nativeRef(S.management).queued > s32(0)) {
            Muted(session, scale, u64(817), S.SyncQueuedLabel(), x + float32(44) * scale, y, width - float32(44) * scale);
            y += float32(32) * scale;
        }
        const row = ListRow(session, scale, s32(818), S.Label("entity.sync_now", "Sync now"), "", x, y, width);
        y = row.y;
        if (row.pressed) { S.Manage("sync"); }
    }
    if (S.CanManage(M.ACCOUNT_ALIAS)) {
        const alias = S.ManagementAlias();
        const row = ListRow(session, scale, s32(819), S.Label("entity.alias", "Username"),
            alias === "" ? S.Label("entity.alias_unset", "Not set") : alias, x, y, width);
        y = row.y;
        if (row.pressed) { S.OpenManagement(S.PAGE_ALIAS); }
    }
    if (CanBackUp()) {
        const row = ListRow(session, scale, s32(823), S.Label("entity.back_up_account", "Back up account"), "", x, y, width);
        y = row.y;
        if (row.pressed) { S.OpenManagement(S.PAGE_BACKUP); }
    }
    if (S.CanManage(M.ACCOUNT_PASSKEY) || S.CanManage(M.ACCOUNT_GOOGLE)) {
        const row = ListRow(session, scale, s32(8810), S.Label("entity.sign_in_methods", "Sign-in options"), "", x, y, width);
        y = row.y;
        if (row.pressed) { S.OpenManagement(S.PAGE_SIGN_IN_METHODS); }
    }
    if (S.CanManage(M.ACCOUNT_IMPORT) || S.CanManage(M.ACCOUNT_DRIVE)) {
        const row = ListRow(session, scale, s32(832), S.Label("entity.sign_in_other", "Sign in to another account"), "", x, y, width);
        y = row.y;
        if (row.pressed) { S.OpenManagement(S.PAGE_IMPORT); }
    }
    if (S.CanManage(M.ACCOUNT_LINK)) {
        const row = ListRow(session, scale, s32(824), S.Label("entity.link_another", "Link another device"), "", x, y, width);
        y = row.y;
        if (row.pressed) { S.OpenManagement(S.PAGE_LINK); }
    }
    y += float32(8) * scale;
    if (S.CanManage(M.ACCOUNT_LOGOUT)) {
        const row = ListRow(session, scale, s32(830), S.Label("entity.logout", "Sign out"), "", x, y, width, s32(0), "", "", true);
        y = row.y;
        if (row.pressed) { S.SignOutPressed(); }
    }
    if (S.CanManage(M.ACCOUNT_CLEAR_REMOTE)) {
        const row = ListRow(session, scale, s32(831), S.Label("entity.clear_remote", "Clear remote data"), "", x, y, width, s32(0), "", "", true);
        y = row.y;
        if (row.pressed) { S.OpenManagement(S.PAGE_CLEAR); }
    }
    return y;
}

function CanBackUp(): boolean { return S.CanManage(M.ACCOUNT_BACKUP) || S.CanManage(M.ACCOUNT_DRIVE); }

function Note(session: Session, scale: float32, key: u64, text: string, x: float32, y: float32, width: float32): float32 {
    const ranges: [NativeText.Range] = [{start: s32(0), end: s32(0)}];
    const props: NativeText.Props = {key: key, text: text, bounds: {x: x, y: y, width: width, height: float32(0)},
        size: s32(float32(14) * scale), wrap: NativeText.Wrap.TextWrapAuto, align: TextAlign.TextAlignStart,
        vertical_align: TextAlign.TextAlignStart, fallback_font: s32(0), style_kind: s32(0), id: s32(0),
        semantic_kind: SemanticKind.SemanticNone, heading_level: s32(0), class_name: s32(0),
        disabled: false, selectable: false, strikethrough: false,
        strong: nativeSlice(ranges, s32(0), s32(0)), typing: false, typed: s32(0),
        links: nativeSlice(ranges, s32(0), s32(0)), typeface: "", line_gap: s32(0),
        rotation: float32(0), origin: {x: float32(0), y: float32(0)}};
    const height = float32(TextHeight(session, props));
    props.bounds.height = height;
    <Text session={session} props={props}/>;
    return y + height + float32(12) * scale;
}

export function BackupOffer(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    const offer = nativeRef(S.management).backup_offer;
    if (!nativeRef(S.management).account || offer === M.BACKUP_OFFER_NONE || !CanBackUp()) { return y; }
    if (offer === M.BACKUP_OFFER_RESAVE) {
        y = Note(session, scale, u64(8870), S.Label("entity.backup_offer_resave", "This backup has no password or uses an older format. Save a new backup protected by a password."), x, y, width);
    } else {
        y = Note(session, scale, u64(8871), S.Label("entity.backup_offer", "Your account has no backup protected by a password yet. Save one so you can sign back in if this device is lost."), x, y, width);
    }
    const accept = WideButton(session, scale, s32(8872), S.Label("entity.backup_offer_accept", "Back up with a password"), x, y, width, true);
    if (accept.pressed) { S.OpenManagement(S.PAGE_BACKUP); }
    const later = WideButton(session, scale, s32(8873), S.Label("entity.not_now", "Not now"), x, accept.y, width, false, true);
    if (later.pressed) { S.Manage("backup_offer_later"); }
    return later.y + float32(8) * scale;
}

function ManagementButton(session: Session, scale: float32, id: s32, label: string, x: float32,
    y: float32, width: float32, operation: string, filled: boolean = false, quiet: boolean = false,
    danger: boolean = false): float32 {
    const row = WideButton(session, scale, id, label, x, y, width, filled, quiet, danger);
    if (row.pressed) { S.Manage(operation); }
    return row.y;
}

export function SignInMethodsPage(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    y = Note(session, scale, u64(8811), S.Label("entity.master_key", "Your .key backup is your master key. Keep it safe."), x, y, width);
    y = Note(session, scale, u64(8812), S.Label("entity.easier_ways", "A passkey, password or Google are only easier ways in."), x, y, width);
    if (S.CanManage(M.ACCOUNT_PASSKEY)) {
        for (let index = s32(0); index < nativeRef(S.management).passkey_count; index += s32(1)) {
            const label = S.PasskeyLabel(index);
            const row = ListRow(session, scale, s32(8820) + index, label === "" ? S.Label("entity.passkey", "Passkey") : label,
                S.Label("entity.remove", "Remove"), x, y, width);
            y = row.y;
            if (row.pressed) { S.RemovePasskey(index); }
        }
        y = ManagementButton(session, scale, s32(8813), S.Label("entity.passkey_add", "Add a passkey"), x, y, width, "passkey_add", true);
        y = Note(session, scale, u64(8814), S.Label("entity.passkey_help", "A passkey unlocks a sealed copy of your key kept on this node. The node never sees it unlocked."), x, y, width);
    }
    if (S.CanManage(M.ACCOUNT_GOOGLE)) {
        if (nativeRef(S.management).google_linked) {
            y = ManagementButton(session, scale, s32(8815), S.Label("entity.google_unlink", "Unlink Google"), x, y, width, "google_unlink", false, true);
        } else {
            y = ManagementButton(session, scale, s32(8816), S.Label("entity.google_link", "Link Google"), x, y, width, "google_link");
        }
        y = Note(session, scale, u64(8817), S.Label("entity.google_help", "Google only finds your account. Your password or passkey still unlocks it."), x, y, width);
    }
    return y;
}

export function BackupPage(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    y = Note(session, scale, u64(8818), S.Label("entity.master_key", "Your .key backup is your master key. Keep it safe."), x, y, width);
    y = Note(session, scale, u64(841), S.Label("entity.no_reset", "No one can reset your password, so keep a backup."), x, y, width);
    y = Note(session, scale, u64(8802), S.Label("entity.backup_help", "If you lose your backup and password and have no other signed-in device, your account cannot be recovered."), x, y, width);
    EditField(session, scale, s32(4), S.Label("entity.password", "Password"),
        {x: x, y: y, width: width, height: float32(48) * scale}, s32(160), true);
    y += float32(64) * scale;
    {
        const password = S.FieldText(s32(4));
        if (password !== "") {
            const needs = S.PasswordNeeds(password);
            if (needs !== "") { y = Note(session, scale, u64(8874), needs, x, y, width); }
        }
    }
    EditField(session, scale, s32(1), S.Label("entity.password_repeat", "Repeat password"),
        {x: x, y: y, width: width, height: float32(48) * scale}, s32(160), true);
    y += float32(64) * scale;
    let drive = false;
    let file = false;
    let online = false;
    if (S.CanManage(M.ACCOUNT_DRIVE)) {
        const row = WideButton(session, scale, s32(848), "Google Drive", x, y, width);
        y = row.y;
        drive = row.pressed;
    }
    if (S.CanManage(M.ACCOUNT_BACKUP)) {
        const save = WideButton(session, scale, s32(803), S.Label("entity.save_backup", "Save backup file"), x, y, width, true);
        file = save.pressed;
        const upload = WideButton(session, scale, s32(8803), S.Label("entity.save_online", "Save backup online"), x, save.y, width);
        y = upload.y;
        online = upload.pressed;
    }
    if (file || drive || online) { S.SubmitProfileBackup(drive ? "drive_backup" : online ? "backup_online" : "backup"); }
    if (S.CanManage(M.ACCOUNT_BACKUP)) {
        y = ManagementButton(session, scale, s32(8804), S.Label("entity.remove_online", "Remove online backup"), x, y, width, "backup_online_remove", false, true);
    }
    return y;
}

export function SignInPage(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    if (nativeRef(S.management).password_needed) {
        y = Note(session, scale, u64(843), S.Label("entity.sign_in_password_help", "Enter the password you chose for this backup."), x, y, width);
        EditField(session, scale, s32(4), S.Label("entity.password", "Password"),
            {x: x, y: y, width: width, height: float32(48) * scale}, s32(160), true);
        const row = WideButton(session, scale, s32(844), S.Label("entity.sign_in", "Sign in"), x, y + float32(64) * scale, width, true);
        if (row.pressed) { S.SubmitBackupPassword(); }
        return ManagementButton(session, scale, s32(845), S.Label("entity.different_backup", "Use a different backup"), x, row.y, width, "import_cancel", false, true);
    }
    y = Note(session, scale, u64(846), S.Label("entity.no_reset", "No one can reset your password, so keep a backup."), x, y, width);
    const file = S.CanManage(M.ACCOUNT_IMPORT);
    const paste = S.CanManage(M.ACCOUNT_PASTE);
    if (file || paste) {
        y = Note(session, scale, u64(8875), S.Label("entity.key_owns_identity", "Your .key file is your identity, and you own it. It signs you in on this device without any server."), x, y, width);
    }
    if (file) { y = ManagementButton(session, scale, s32(805), S.Label("entity.choose_key_file", "Choose key file"), x, y, width, "import", true); }
    if (paste) { y = ManagementButton(session, scale, s32(804), S.Label("entity.paste_backup", "Paste backup"), x, y, width, "import_paste", !file); }
    if (file || paste) {
        y = Note(session, scale, u64(8876), S.Label("entity.easier_ways", "A passkey, password or Google are only easier ways in."), x, y, width);
    }
    if (S.CanManage(M.ACCOUNT_PASSKEY)) {
        y = ManagementButton(session, scale, s32(8830), S.Label("entity.passkey_sign_in", "Sign in with a passkey"), x, y, width, "passkey_sign_in");
    } else {
        y = Note(session, scale, u64(8831), S.Label("entity.passkey_unavailable", "Passkeys are not available here. Use your password."), x, y, width);
    }
    if (S.CanManage(M.ACCOUNT_GOOGLE)) {
        y = ManagementButton(session, scale, s32(8832), S.Label("entity.google_sign_in", "Sign in with Google"), x, y, width, "google_sign_in");
        y = Note(session, scale, u64(8833), S.Label("entity.google_help", "Google only finds your account. Your password or passkey still unlocks it."), x, y, width);
    }
    S.FillFoundAccount();
    EditField(session, scale, s32(7), S.Label("entity.sign_in_account", "Username or public ID"),
        {x: x, y: y, width: width, height: float32(48) * scale}, s32(70));
    y += float32(64) * scale;
    EditField(session, scale, s32(4), S.Label("entity.password", "Password"),
        {x: x, y: y, width: width, height: float32(48) * scale}, s32(160), true);
    const signIn = WideButton(session, scale, s32(8805), S.Label("entity.sign_in", "Sign in"), x, y + float32(64) * scale, width, true);
    if (signIn.pressed) { S.SubmitOnlinePassword(); }
    y = Note(session, scale, u64(8806), S.Label("entity.sign_in_online_help", "This works if you saved a backup online. Otherwise use your backup file or link a device."), x, signIn.y, width);
    if (S.CanManage(M.ACCOUNT_DRIVE)) { y = ManagementButton(session, scale, s32(849), "Google Drive", x, y, width, "drive_import"); }
    return y;
}

export function ConfirmPage(session: Session, scale: float32, x: float32, y: float32, width: float32, page: s32): float32 {
    const explanation = page === S.PAGE_CLEAR ? S.Label("entity.clear_remote_help", "Removes this account's data from its node.")
        : page === S.PAGE_SWITCH ? S.Label("entity.switch_help", "Keep this device's records with the new account?")
        : S.Label("entity.logout_help", "Your records stay on this device.");
    y = Note(session, scale, u64(806), explanation, x, y, width);
    if (page === S.PAGE_LOGOUT) {
        if (S.SignOutWarns()) {
            y = Note(session, scale, u64(847), S.Label("entity.sign_out_warning", "Back up your key first. Without a backup or another signed-in device you cannot sign back in."), x, y, width);
            if (CanBackUp()) {
                const row = WideButton(session, scale, s32(8807), S.Label("entity.back_up_key", "Back up key"), x, y, width, true);
                y = row.y;
                if (row.pressed) {
                    nativeSet(nativeRef(S.sign_out_after_backup), true);
                    S.OpenManagement(S.PAGE_BACKUP);
                }
            }
        }
        return ManagementButton(session, scale, s32(8808), S.Label("entity.logout", "Sign out"), x, y, width, "logout", false, false, true);
    }
    if (page === S.PAGE_SWITCH) {
        const merge = WideButton(session, scale, s32(807), S.Label("entity.merge", "Keep and merge"), x, y, width, true);
        if (merge.pressed) { S.Manage("switch_apply", "", "", s32(1)); }
        const replace = WideButton(session, scale, s32(808), S.Label("entity.replace", "Replace them"), x, merge.y, width, false, false, true);
        y = replace.y;
        if (replace.pressed) { S.Manage("switch_apply", "", "", s32(2)); }
    } else {
        y = ManagementButton(session, scale, s32(807), S.PageTitle(), x, y, width, "clear_remote", false, false, true);
    }
    const cancel = WideButton(session, scale, s32(809), S.Label("entity.cancel", "Cancel"), x, y, width, false, true);
    if (cancel.pressed) {
        if (page === S.PAGE_SWITCH) { S.Manage("switch_cancel"); }
        S.ManagementBack();
    }
    return cancel.y;
}

export function LinkPage(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    const stage = nativeRef(S.management).link_stage;
    if (stage === s32(0) || stage === s32(7)) {
        const message = S.ManagementLinkMessage();
        if (stage === s32(7) && message !== "") {
            Paragraph(session, scale, u64(832), message, x, y, width, float32(48));
            y += float32(56) * scale;
        }
        y = ManagementButton(session, scale, s32(833), S.Label("entity.show_code", "Show a code"), x, y, width, "link_show", true);
        if (S.CanManage(M.ACCOUNT_SCAN)) { y = ManagementButton(session, scale, s32(834), S.Label("entity.scan_code", "Scan a code"), x, y, width, "link_scan"); }
        if (S.CanManage(M.ACCOUNT_PASTE)) { y = ManagementButton(session, scale, s32(835), S.Label("entity.paste_code", "Paste a code"), x, y, width, "link_paste"); }
        y += float32(8) * scale;
        EditField(session, scale, s32(5), S.Label("entity.enter_code", "Or type a code"),
            {x: x, y: y, width: width - float32(112) * scale, height: float32(48) * scale}, s32(1023));
        if (<Button session={session} props={{key: u64(836), id: s32(836), label: S.Label("entity.connect", "Connect"),
            bounds: {x: x + width - float32(104) * scale, y: y, width: float32(104) * scale, height: float32(48) * scale},
            disabled: S.FieldText(s32(5)) === "", tone: ButtonTone.ButtonToneNeutral, emphasis: ButtonEmphasis.ButtonEmphasisSoft}}/>) {
            S.JoinLink();
        }
        return y + float32(64) * scale;
    }
    const code = S.ManagementLinkCode();
    if (code !== "") {
        y += ConnectionCode(session, scale, code, x, y, width) + float32(12) * scale;
        const copy = WideButton(session, scale, s32(837), S.Label("entity.copy_code", "Copy code"), x, y, width, false, true);
        y = copy.y;
        if (copy.pressed) { S.CopyLinkCode(); }
    }
    const message = S.ManagementLinkMessage();
    if (message !== "") {
        Paragraph(session, scale, u64(838), message, x, y, width, float32(48), s32(16));
        y += float32(56) * scale;
    }
    if (stage === s32(2) || stage === s32(4)) { y = ManagementButton(session, scale, s32(839), S.Label("entity.confirm_device", "The digits match, connect"), x, y, width, "link_confirm", true); }
    if (stage !== s32(6)) { y = ManagementButton(session, scale, s32(842), S.Label("entity.cancel", "Cancel"), x, y, width, "link_cancel", false, true); }
    return y;
}
