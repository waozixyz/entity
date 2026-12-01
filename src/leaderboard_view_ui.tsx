import * as S from "leaderboard_view";
import * as Model from "leaderboard_model";
import * as Profile from "model";
import * as Pictures from "picture_image";
import * as Theme from "profile_theme";
import * as App from "kryon/app_context";
import { TextUntilNul } from "std/text_buffer";
import { FormatInteger } from "std/number_text";
import { Session } from "kryon/session";
import { Rectangle, Vector2 } from "kryon/geometry";
import * as NativeText from "kryon/text";
import * as NativeImage from "kryon/image";
import * as NativeScroll from "kryon/scroll";
import { TextAlign } from "kryon/text_align";
import * as NativeDropdown from "kryon/dropdown";
import { Text } from "kryon/tsx/text";
import { Button } from "kryon/tsx/button";
import { Box } from "kryon/tsx/box";
import { Image } from "kryon/tsx/image";
import { SvgIcon } from "kryon/tsx/svg_icon";
import { Dropdown } from "kryon/tsx/dropdown";
import { Scroll } from "kryon/tsx/scroll";

function Label(key: string, fallback: string): string { return S.LeaderboardLabel(key, fallback); }
function Line(session: Session, key: u64, text: string, bounds: Rectangle, font: s32): void {
    <Text session={session} props={{key: key, text: text, bounds: bounds, size: font, wrap: NativeText.Wrap.TextWrapAuto}}/>;
}
function Picture(session: Session, key: u64, icon: s32, bounds: Rectangle): void {
    const picture = Profile.EntityPictureFromPublicIcon(icon);
    const abstract = Profile.EntityAbstractFromPublicIcon(icon);
    if (picture < s32(0) && abstract < s32(0)) {
        <SvgIcon session={session} props={{bounds: bounds,
            shape: "S1.7rr:M12 12C16 12 18 16 18 20H6C6 16 8 12 12 12ZM16 6C16 8.21 14.21 10 12 10C9.79 10 8 8.21 8 6C8 3.79 9.79 2 12 2C14.21 2 16 3.79 16 6",
            color: Theme.ThemeOr("text", u32(0xe5eef3ff), u32(0x203b4bff))}}/>;
        return;
    }
    const image = Pictures.EntityIconImage(icon, bounds, Label("entity.picture", "Profile picture"));
    image.key = key;
    const path = S.ProfileLeaderboardAssetPath(image.asset_path);
    image.asset_path = path;
    <Image session={session} props={image}/>;
    S.ProfileLeaderboardRelease(path);
}
export function Wurm(session: Session, key: u64, icon: s32, bounds: Rectangle): boolean {
    const skin = icon >= s32(1) && icon <= s32(13) ? icon - s32(1) : s32(0);
    const asset = skin === s32(0) ? "assets/entity/wurm-base.webp" : skin <= s32(6) ? "assets/entity/wurm-skins.webp" : skin <= s32(8) ? "assets/entity/wurm-special-skins.webp" : "assets/entity/wurm-reward-skins.webp";
    if (App.AppSupports("entity.asset") && App.AppService("entity.asset", asset) !== "available") { return false; }
    const path = S.ProfileLeaderboardAssetPath(asset);
    for (let segment = s32(0); segment < s32(3); segment += s32(1)) {
        const head = segment === s32(2);
        const size = bounds.width * (head ? float32(0.65) : float32(0.37));
        let source: Rectangle = {x: head ? float32(64) : float32(128), y: float32(96), width: float32(32), height: float32(32)};
        if (skin >= s32(1) && skin <= s32(6)) {
            source = {x: head ? float32(0) : float32(180), y: float32(skin - s32(1)) * float32(180), width: float32(180), height: float32(180)};
        } else if (skin >= s32(9)) {
            source = {x: head ? float32(0) : float32(256), y: float32(skin - s32(9)) * float32(256), width: float32(256), height: float32(256)};
        } else if (skin >= s32(7)) {
            const column = (skin === s32(7) ? s32(0) : s32(2)) + (head ? s32(0) : s32(1));
            if (column === s32(0)) { source = {x: 79, y: 87, width: 464, height: 491}; }
            else if (column === s32(1)) { source = {x: 543, y: 155, width: 497, height: 429}; }
            else if (column === s32(2)) { source = {x: 1086, y: 105, width: 520, height: 534}; }
            else { source = {x: 1696, y: 182, width: 410, height: 405}; }
        }
        <Image session={session} props={{key: key + u64(segment), asset_path: path,
            bounds: {x: bounds.x + float32(segment) * bounds.width * float32(0.18),
                y: bounds.y + (head ? bounds.height * float32(0.08) : bounds.height * float32(0.45)), width: size, height: size},
            source: source, fit: NativeImage.ImageFit.ImageFitContain, smooth: true, alt_text: Label("entity.picture", "Profile picture")}}/>;
    }
    S.ProfileLeaderboardRelease(path);
    return true;
}
function Shovey(session: Session, key: u64, game: string, icon: s32, bounds: Rectangle): boolean {
    const asset = Model.ProfileLeaderboardShoveyAsset(game, icon);
    if (asset === "") { return false; }
    if (App.AppSupports("entity.asset") && App.AppService("entity.asset", asset) !== "available") { return false; }
    const path = S.ProfileLeaderboardAssetPath(asset);
    <Image session={session} props={{key: key, asset_path: path, bounds: bounds, fit: NativeImage.ImageFit.ImageFitContain,
        smooth: false, alt_text: Label("entity.picture", "Profile picture")}}/>;
    S.ProfileLeaderboardRelease(path);
    return true;
}

function Content(session: Session, view: NativeScroll.ScrollResult, scale: float32, font: s32,
    page: NativeRef<Model.ProfileLeaderboard>, choices: NativeSlice<s32>, count: s32, columns: s32, rows: s32, rowHeight: s32): void {
    const x = view.content.x;
    const width = view.content.width;
    let y = view.content.y;
    const choiceWidth = (width - float32(columns - s32(1)) * float32(8) * scale) / float32(columns);
    const current = nativeAt(page.boards, page.selected);
    const choiceCount = count > s32(1) ? count : s32(0);
    for (let index = s32(0); index < choiceCount; index += s32(1)) {
        const chosen = nativeAt(choices, index);
        const board = nativeAt(page.boards, chosen);
        if (<Button session={session} props={{id: s32(55100) + index,
            bounds: {x: x + float32(index % columns) * (choiceWidth + float32(8) * scale),
                y: y + float32(index / columns) * float32(48) * scale, width: choiceWidth, height: float32(40) * scale},
            label: TextUntilNul(nativeSlice(board.title)), selected: chosen === page.selected, fit_content: true}}/> && chosen !== page.selected) {
            S.ProfileLeaderboardSelect(chosen, s32(0));
        }
    }
    y += float32(rows) * float32(48) * scale + float32(8) * scale;
    const average = nativeAt(current.average, s32(0)) !== u8(0);
    const nameWidth = width * (average ? float32(0.5) : float32(0.666667));
    const valueWidth = (width - nameWidth) / (average ? float32(2) : float32(1));
    <Text session={session} props={{key: u64(55200), text: Label("profile_friends_title", "Friends"),
        bounds: {x: x + float32(84) * scale, y: y, width: nameWidth - float32(92) * scale, height: float32(44) * scale},
        size: font, vertical_align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
    const metrics = average ? s32(2) : s32(1);
    for (let metric = s32(0); metric < metrics; metric += s32(1)) {
        const left = x + nameWidth + float32(metric) * valueWidth;
        const label = TextUntilNul(metric === s32(0) ? nativeSlice(current.primary) : nativeSlice(current.average));
        if (<Button session={session} props={{id: s32(55201) + metric, bounds: {x: left, y: y, width: valueWidth, height: float32(44) * scale},
            label: label, invisible: true}}/> && metric !== page.metric) { S.ProfileLeaderboardSelect(page.selected, metric); }
        <Text session={session} props={{key: u64(s32(55210) + metric), text: label,
            bounds: {x: left + float32(8) * scale, y: y, width: valueWidth - float32(16) * scale, height: float32(44) * scale},
            size: font, align: TextAlign.TextAlignEnd, vertical_align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
        if (metric === page.metric) {
            <Box session={session} props={{key: u64(s32(55220) + metric),
                bounds: {x: left + float32(8) * scale, y: y + float32(42) * scale, width: valueWidth - float32(16) * scale, height: float32(2) * scale}, fill: {r: u8(73), g: u8(166), b: u8(142), a: u8(255)}}}/>;
        }
    }
    y += float32(44) * scale;
    for (let index = s32(0); index < page.row_count; index += s32(1)) {
        const row = nativeAt(page.rows, index);
        const rowY = y + float32(index * rowHeight);
        const key = u64(s32(55400) + index * s32(16));
        if (row.own || index % s32(2) === s32(1)) {
            <Box session={session} props={{key: key, bounds: {x: x, y: rowY, width: width, height: float32(rowHeight)},
                fill: row.own ? {r: u8(156), g: u8(188), b: u8(143), a: u8(64)} : {r: u8(156), g: u8(156), b: u8(156), a: u8(24)}, radius: float32(8) * scale}}/>;
        }
        const bytes: [
            u8, u8, u8, u8,
            u8, u8, u8, u8,
            u8, u8, u8, u8,
            u8, u8, u8, u8
        ] = [u8(0), u8(0), u8(0), u8(0), u8(0), u8(0), u8(0), u8(0), u8(0), u8(0), u8(0), u8(0), u8(0), u8(0), u8(0), u8(0)];
        const rank: S.ProfileLeaderboardRankText = {bytes: bytes};
        const rankText = FormatInteger(s64(index + s32(1)), nativeSlice(rank.bytes));
        <Text session={session} props={{key: key + u64(1), text: rankText,
            bounds: {x: x + float32(8) * scale, y: rowY, width: float32(24) * scale, height: float32(rowHeight)},
            size: font, align: TextAlign.TextAlignEnd, vertical_align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
        <Text session={session} props={{key: key + u64(2), text: TextUntilNul(nativeSlice(row.name)),
            bounds: {x: x + float32(84) * scale, y: rowY, width: nameWidth - float32(92) * scale, height: float32(rowHeight)},
            size: font, vertical_align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
        <Text session={session} props={{key: key + u64(3), text: TextUntilNul(nativeSlice(row.value)),
            bounds: {x: x + nameWidth + float32(8) * scale, y: rowY, width: valueWidth - float32(16) * scale, height: float32(rowHeight)},
            size: font, align: TextAlign.TextAlignEnd, vertical_align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
        const pictureBounds: Rectangle = {x: x + float32(40) * scale, y: rowY + float32(6) * scale, width: float32(32) * scale, height: float32(32) * scale};
        const game = TextUntilNul(nativeSlice(current.id));
        const worm = (game === "xyz.waozi.wurm" || game === "wurm") && Wurm(session, key + u64(5), row.game_icon, pictureBounds);
        const shovey = Shovey(session, key + u64(5), game, row.game_icon, pictureBounds);
        if (!worm && !shovey) { Picture(session, key + u64(5), row.icon, pictureBounds); }
        if (average) {
            <Text session={session} props={{key: key + u64(4), text: TextUntilNul(nativeSlice(row.average)),
                bounds: {x: x + nameWidth + valueWidth + float32(8) * scale, y: rowY, width: valueWidth - float32(16) * scale, height: float32(rowHeight)},
                size: font, align: TextAlign.TextAlignEnd, vertical_align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
        }
    }
}

export function Leaderboard(navigation: boolean): boolean {
    if (!S.ProfileLeaderboardPrepareFrame()) { return false; }
    const page = nativeRef(S.profile_leaderboard_page);
    const session = App.AppSession();
    let scale = App.AppScale();
    if (scale <= float32(0)) { scale = float32(1); }
    const area = App.AppBounds();
    let width = area.width - float32(32) * scale;
    if (width > float32(720) * scale) { width = float32(720) * scale; }
    if (width < float32(120) * scale) { return true; }
    const x = area.x + (area.width - width) * float32(0.5);
    let y = area.y + float32(12) * scale;
    const font = s32(float32(14) * scale);
    if (navigation) {
        if (<Button session={session} props={{id: s32(55000), bounds: {x: x, y: y, width: width, height: float32(44) * scale}, label: Label("entity.back", "Back")}}/>) { nativeSet(nativeRef(S.profile_leaderboard_open), false); }
        y += float32(56) * scale;
        Line(session, u64(55001), Label("leaderboard_title", "Leaderboard"), {x: x, y: y, width: width, height: float32(36) * scale}, s32(float32(24) * scale));
        y += float32(44) * scale;
    }
    if (page.error) {
        Line(session, u64(55004), Label("leaderboard_refresh_failed", "Could not refresh the leaderboard."), {x: x, y: y, width: width, height: float32(64) * scale}, font);
        y += float32(48) * scale;
        if (<Button session={session} props={{id: s32(55005), bounds: {x: x, y: y, width: width, height: float32(44) * scale}, label: Label("profile_dew_retry", "Try again")}}/>) { S.ProfileLeaderboardRefresh(); }
        y += float32(56) * scale;
    }
    if (!S.profile_leaderboard_ready || page.board_count === s32(0)) { return true; }
    const current = nativeAt(page.boards, page.selected);
    const points: [Vector2] = [{x: float32(0), y: float32(0)}];
    const emptyImage: NativeImage.Props = {asset_path: "", alt_text: "",
        bounds: {x: float32(0), y: float32(0), width: float32(0), height: float32(0)},
        source: {x: float32(0), y: float32(0), width: float32(0), height: float32(0)},
        origin: {x: float32(0), y: float32(0)},
        rotation: float32(0), fit: NativeImage.ImageFit.ImageFitStretch, class_name: s32(0), id: s32(0), radius: float32(0),
        texture: {id: u32(0), width: s32(0), height: s32(0), mipmaps: s32(0), format: s32(0)},
        tint: u32(0), key: u64(0), smooth: false,
        mesh: {columns: s32(0), rows: s32(0), points: nativeSlice(points, s32(0), s32(0))},
        clip_polygon: nativeSlice(points, s32(0), s32(0)),
        preview_path: "", full_size: {x: float32(0), y: float32(0)}};
    const emptyOption: NativeDropdown.Option = {key: u64(0), label: "", image: emptyImage,
        disabled: false, separator_before: false, action_shape: "", action_label: ""};
    const apps: [
        NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option,
        NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option,
        NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option,
        NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option,
        NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option,
        NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option,
        NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option,
        NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option, NativeDropdown.Option
    ] = [
        emptyOption, emptyOption, emptyOption, emptyOption, emptyOption, emptyOption, emptyOption, emptyOption,
        emptyOption, emptyOption, emptyOption, emptyOption, emptyOption, emptyOption, emptyOption, emptyOption,
        emptyOption, emptyOption, emptyOption, emptyOption, emptyOption, emptyOption, emptyOption, emptyOption,
        emptyOption, emptyOption, emptyOption, emptyOption, emptyOption, emptyOption, emptyOption, emptyOption
    ];
    const first: [
        s32, s32, s32, s32,
        s32, s32, s32, s32,
        s32, s32, s32, s32,
        s32, s32, s32, s32,
        s32, s32, s32, s32,
        s32, s32, s32, s32,
        s32, s32, s32, s32,
        s32, s32, s32, s32
    ] = [
        s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0),
        s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0),
        s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0),
        s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0)
    ];
    const choices: [
        s32, s32, s32, s32,
        s32, s32, s32, s32,
        s32, s32, s32, s32,
        s32, s32, s32, s32,
        s32, s32, s32, s32,
        s32, s32, s32, s32,
        s32, s32, s32, s32,
        s32, s32, s32, s32
    ] = [
        s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0),
        s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0),
        s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0),
        s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0), s32(0)
    ];
    const lists: S.ProfileLeaderboardChoices = {apps: apps, first: first, choices: choices};
    let appCount = s32(0);
    let selectedApp = s32(0);
    for (let index = s32(0); index < page.board_count; index += s32(1)) {
        const board = nativeAt(page.boards, index);
        const app = TextUntilNul(nativeSlice(board.app));
        let seen = false;
        for (let prior = s32(0); prior < appCount; prior += s32(1)) {
            const old = nativeAt(page.boards, nativeAt(lists.first, prior));
            if (TextUntilNul(nativeSlice(old.app)) === app) { seen = true; }
        }
        if (seen) { continue; }
        if (app === TextUntilNul(nativeSlice(current.app))) { selectedApp = appCount; }
        nativeSet(lists.first, appCount, index);
        nativeSet(lists.apps, appCount, {label: TextUntilNul(nativeSlice(nativeAt(page.boards, index).app_title)), key: u64(0), image: emptyImage,
        disabled: false, separator_before: false, action_shape: "", action_label: ""});
        appCount += s32(1);
    }
    if (appCount > s32(1)) {
        const menu = <Dropdown session={session} props={{id: s32(55003), bounds: {x: x, y: y, width: width, height: float32(44) * scale}, selected_index: selectedApp, scale: scale}} options={nativeSlice(lists.apps, s32(0), appCount)}/>;
        if (menu.changed && menu.selected_index >= s32(0) && menu.selected_index < appCount) { S.ProfileLeaderboardSelect(nativeAt(lists.first, menu.selected_index), s32(0)); }
        y += float32(56) * scale;
    }
    let count = s32(0);
    for (let index = s32(0); index < page.board_count; index += s32(1)) {
        const board = nativeAt(page.boards, index);
        if (TextUntilNul(nativeSlice(board.app)) === TextUntilNul(nativeSlice(current.app))) { nativeSet(lists.choices, count, index); count += s32(1); }
    }
    let columns = s32((width + float32(8) * scale) / (float32(168) * scale));
    if (columns < s32(2)) { columns = s32(2); }
    let rows = s32(0);
    if (count > s32(1)) { rows = (count + columns - s32(1)) / columns; columns = (count + rows - s32(1)) / rows; }
    const rowHeight = s32(float32(44) * scale);
    const contentHeight = s32(float32(rows) * float32(48) * scale + float32(116) * scale) + page.row_count * rowHeight;
    const scroll = <Scroll session={session} props={{key: u64(55300), bounds: {x: x, y: y, width: width, height: area.y + area.height - y - float32(8) * scale},
        content_height: contentHeight, scroll_offset: S.profile_leaderboard_scroll}} children={(view: NativeScroll.ScrollResult): void => {
        Content(session, view, scale, font, page, nativeSlice(lists.choices), count, columns, rows, rowHeight);
    }}/>;
    nativeSet(nativeRef(S.profile_leaderboard_scroll), scroll.scroll_offset);
    if (scroll.opened && page.row_count > s32(0)) { App.AppKeyboard(false); }
    return true;
}
