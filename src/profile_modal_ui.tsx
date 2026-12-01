import { SemanticKind } from "kryon/semantic";
import * as S from "entity";
import * as App from "kryon/app_context";
import * as NativeModal from "kryon/modal";
import * as NativeScroll from "kryon/scroll";
import * as NativeText from "kryon/text";
import * as Sets from "picture_sets";
import { Session } from "kryon/session";
import { Rectangle } from "kryon/geometry";
import { TextAlign } from "kryon/text_align";
import { TextWidth, TextHeight } from "kryon/text_measure";
import { ContentAlignment, ButtonTone, ButtonEmphasis } from "kryon/control_props";
import { ThemeOr } from "profile_theme";
import { ColorFromPacked } from "kryon/drawing_props";
import { Box } from "kryon/tsx/box";
import { Button } from "kryon/tsx/button";
import { Image } from "kryon/tsx/image";
import { ResolvedModal } from "kryon/tsx/modal";
import { Scroll } from "kryon/tsx/scroll";
import { Text } from "kryon/tsx/text";
import { Action, TextLine } from "ui_controls";

export function ConnectionCode(session: Session, scale: float32, text: string, x: float32, y: float32, width: float32): float32 {
    const modules = S.ConnectionCodeModules(text);
    if (modules === s32(0)) { return float32(0); }
    let limit = s32(width);
    if (limit > s32(float32(260) * scale)) { limit = s32(float32(260) * scale); }
    const cell = limit / modules;
    if (cell < s32(1)) { return float32(0); }
    const side = float32(cell * modules);
    const left = s32(x + (width - side) * float32(0.5));
    const top = s32(y);
    <Box session={session} props={{key: u64(19000), radius: float32(8) * scale,
        bounds: {x: float32(left), y: y, width: side, height: side}, fill: ColorFromPacked(u32(0xffffffff))}}/>;
    for (let index = s32(0); index < S.qr_rect_count; index += s32(1)) {
        const rect = S.ConnectionCodeRect(index);
        <Box session={session} props={{key: u64(s32(20000) + index), fill: ColorFromPacked(u32(0x000000ff)),
            bounds: {x: float32(left + (rect.column + s32(4)) * cell), y: float32(top + (rect.row + s32(4)) * cell),
                width: float32(rect.width * cell), height: float32(rect.height * cell)}}}/>;
    }
    return side;
}

function CopyIdLabel(): string {
    return S.public_id_copied ? S.Label("entity.copied", "Copied") : S.Label("entity.copy_id", "Copy public ID");
}

export function PublicIdLine(session: Session, scale: float32, id: s32, bounds: Rectangle): void {
    const textBounds: Rectangle = {x: bounds.x, y: bounds.y, width: bounds.width - float32(48) * scale, height: bounds.height};
    const key = u64(id + s32(1000));
    const size = s32(float32(14) * scale);
    let nameWidth = s32(0);
    {
        const ranges: [NativeText.Range] = [{start: s32(0), end: s32(0)}];
        const measure: NativeText.Props = {key: key, text: S.AccountName(), bounds: textBounds, size: size,
            align: TextAlign.TextAlignCenter, vertical_align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis,
            fallback_font: s32(0), style_kind: s32(0), id: s32(0),
            semantic_kind: SemanticKind.SemanticNone, heading_level: s32(0), class_name: s32(0),
            disabled: false, selectable: false, strikethrough: false,
            strong: nativeSlice(ranges, s32(0), s32(0)), typing: false, typed: s32(0),
            links: nativeSlice(ranges, s32(0), s32(0)),
            typeface: "", line_gap: s32(0),
            rotation: float32(0), origin: {x: float32(0), y: float32(0)}};
        nameWidth = TextWidth(session, measure);
    }
    {
        const nameFits = nameWidth <= s32(textBounds.width);
        const text = nameFits ? S.AccountName() : S.ShortId(S.ManagementPublicId());
        const ranges: [NativeText.Range] = [{start: s32(0), end: s32(0)}];
        const props: NativeText.Props = {key: key, text: text, bounds: textBounds, size: size,
            align: TextAlign.TextAlignCenter, vertical_align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis,
            fallback_font: s32(0), style_kind: s32(0), id: s32(0),
            semantic_kind: SemanticKind.SemanticNone, heading_level: s32(0), class_name: s32(0),
            disabled: false, selectable: false, strikethrough: false,
            strong: nativeSlice(ranges, s32(0), s32(0)), typing: false, typed: s32(0),
            links: nativeSlice(ranges, s32(0), s32(0)),
            typeface: "", line_gap: s32(0),
            rotation: float32(0), origin: {x: float32(0), y: float32(0)}};
        const textWidth = nameFits ? nameWidth : TextWidth(session, props);
        let groupWidth = float32(textWidth) + float32(52) * scale;
        if (groupWidth > bounds.width) { groupWidth = bounds.width; }
        textBounds.x = bounds.x + (bounds.width - groupWidth) * float32(0.5);
        textBounds.width = groupWidth - float32(52) * scale;
        props.bounds = textBounds;
        <Text session={session} props={props}/>;
    }
    if (<Button session={session} props={{key: u64(id), id: id, bounds: textBounds,
        label: S.Label("entity.public_id", "Public ID"), invisible: true}}/>) { S.OpenOwnPublicId(); }
    if (<Button session={session} props={{key: u64(id + s32(1)), id: id + s32(1),
        bounds: {x: textBounds.x + textBounds.width + float32(8) * scale, y: bounds.y, width: float32(44) * scale, height: float32(44) * scale},
        label: CopyIdLabel(), icon_only: true,
        icon_shape: S.public_id_copied ? "S1.8rr:M5 12L10 17L20 7" : "S1.6rr:M8 8H20V20H8ZM16 8V4H4V16H8",
        tone: ButtonTone.ButtonToneNeutral, emphasis: ButtonEmphasis.ButtonEmphasisGhost}}/>) { S.CopyPublicId(S.ManagementPublicId()); }
}

function ModalBounds(scale: float32, margin: float32, maxWidth: float32, maxHeight: float32): Rectangle {
    const area = App.AppBounds();
    let width = area.width - margin * scale;
    if (width > maxWidth * scale) { width = maxWidth * scale; }
    let height = area.height - float32(24) * scale;
    if (height > maxHeight * scale) { height = maxHeight * scale; }
    return {x: area.x + (area.width - width) * float32(0.5), y: area.y + (area.height - height) * float32(0.5),
        width: width, height: height};
}

export function PublicIdModal(session: Session, scale: float32): void {
    if (!S.public_id_open) { return; }
    if (!S.PublicIdValid()) { nativeSet(nativeRef(S.public_id_open), false); return; }
    const identity = S.PublicIdTarget();
    const modal = <ResolvedModal session={session} props={{key: u64(19500), id: s32(19500),
        title: S.Label("entity.public_id", "Public ID"), bounds: ModalBounds(scale, float32(32), float32(680), float32(520)),
        scale: scale, has_right_action: true, right_label: S.Label("entity.done", "Done")}}
        children={(m: NativeModal.ModalFrameResult): void => {
            const content = m.layout.content;
            const font = s32(float32(15) * scale);
            const inner = content.width - float32(16) * scale;
            const ranges: [NativeText.Range] = [{start: s32(0), end: s32(0)}];
            const props: NativeText.Props = {key: u64(19502), text: S.WrappedCode(session, identity, inner, font),
                bounds: {x: float32(0), y: float32(0), width: inner, height: float32(0)},
                size: font, align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapAuto,
                fallback_font: s32(0), style_kind: s32(0), id: s32(0),
                semantic_kind: SemanticKind.SemanticNone, heading_level: s32(0), class_name: s32(0),
                vertical_align: TextAlign.TextAlignStart,
                disabled: false, selectable: false, strikethrough: false,
                strong: nativeSlice(ranges, s32(0), s32(0)), typing: false, typed: s32(0),
                links: nativeSlice(ranges, s32(0), s32(0)),
                typeface: "", line_gap: s32(0),
                rotation: float32(0), origin: {x: float32(0), y: float32(0)}};
            let idHeight = float32(TextHeight(session, props)) + float32(16) * scale;
            if (idHeight < float32(44) * scale) { idHeight = float32(44) * scale; }
            const scroll = <Scroll session={session} props={{key: u64(19501), bounds: content,
                content_height: s32(float32(336) * scale + idHeight), scroll_offset: S.public_id_scroll, scale: scale}}
                children={(view: NativeScroll.ScrollResult): void => {
                    let y = view.content.y;
                    const x = view.content.x;
                    const width = view.content.width;
                    y += ConnectionCode(session, scale, identity, x, y, width) + float32(16) * scale;
                    const line = props;
                    line.bounds = {x: x + float32(8) * scale, y: y, width: width - float32(16) * scale, height: idHeight};
                    <Text session={session} props={line}/>;
                    if (<Button session={session} props={{key: u64(19503), id: s32(19503),
                        bounds: line.bounds, label: identity, invisible: true}}/>) { S.CopyPublicId(identity); }
                    y += idHeight;
                    if (Action(session, s32(19504), CopyIdLabel(), {x: x, y: y, width: width, height: float32(44) * scale})) {
                        S.CopyPublicId(identity);
                    }
                }}/>;
            nativeSet(nativeRef(S.public_id_scroll), scroll.scroll_offset);
        }}/>;
    if (modal.dismissed || modal.right_clicked) { nativeSet(nativeRef(S.public_id_open), false); }
    if (modal.opened) { App.AppKeyboard(false); }
}

export function ProfilePicture(session: Session, id: s32, bounds: Rectangle): void {
    const image = S.ProfilePictureImage(bounds);
    <Image session={session} props={image}/>;
    S.ReleaseProfilePicturePath(image.asset_path);
    if (<Button session={session} props={{key: u64(id), id: id, bounds: bounds,
        label: S.Label("entity.change_picture", "Change picture"), invisible: true}}/>) { S.OpenPicturePicker(); }
}

// Groups 0 and 1 are the classic and abstract pictures; group 2 + set is an
// app's collection. Locked collections are never drawn at all.
function PictureGroupVisible(group: s32): boolean {
    return group < s32(2) || S.PictureGroupUnlocked(group);
}

function PictureGroupHeight(scale: float32, columns: s32, group: s32): float32 {
    if (!PictureGroupVisible(group)) { return float32(0); }
    let height = float32(64) * scale;
    if (S.PictureGroupExpanded(group)) {
        height += float32((S.PictureGroupCount(group) + columns - s32(1)) / columns) * float32(84) * scale;
    }
    return height;
}

function DrawPictureGroup(session: Session, scale: float32, content: Rectangle, y: float32, columns: s32, group: s32): float32 {
    if (!PictureGroupVisible(group)) { return y; }
    const size = float32(64) * scale;
    const gap = (content.width - float32(columns) * size) / float32(columns - s32(1));
    const title = group === s32(0) ? S.Label("entity.picture_classic", "Classic")
        : group === s32(1) ? S.Label("entity.picture_abstract", "Abstract") : Sets.PfpSetTitle(group - s32(2));
    if (<Button session={session} props={{key: u64(s32(76100) + group), id: s32(76100) + group,
        label: title,
        icon_shape: S.PictureGroupExpanded(group) ? "S2rr:M6 9L12 15L18 9" : "S2rr:M9 6L15 12L9 18",
        content_alignment: ContentAlignment.ContentAlignmentStart, emphasis: ButtonEmphasis.ButtonEmphasisGhost,
        bounds: {x: content.x, y: y, width: content.width, height: float32(56) * scale}}}/>) { S.TogglePictureGroup(group); }
    y += float32(64) * scale;
    if (!S.PictureGroupExpanded(group)) { return y; }
    let position = s32(0);
    const limit = group === s32(0) ? s32(28) : group === s32(1) ? s32(3) : Sets.PfpSetCount(group - s32(2));
    for (let index = s32(0); index < limit; index += s32(1)) {
        if (group === s32(0) && !S.DefaultPictureAllowed(index)) { continue; }
        const bounds: Rectangle = {x: content.x + float32(position % columns) * (size + gap),
            y: y + float32(position / columns) * float32(84) * scale, width: size, height: size};
        const kind = group === s32(0) ? s32(0) : group === s32(1) ? s32(1) : s32(3);
        const choice = kind === s32(3) ? Sets.PfpSetFirst(group - s32(2)) + index : index;
        const image = kind === s32(0) ? S.Picture(choice, bounds)
            : kind === s32(1) ? S.AbstractPicture(choice, bounds) : S.SetPicture(choice, bounds);
        const id = kind === s32(3) ? s32(76800) + choice : s32(76400) + group * s32(100) + index;
        const selected = <Button session={session} props={{key: u64(id), id: id, label: title, icon_only: true,
            image: image, selected: S.PictureSelected(kind, choice), bounds: bounds}}/>;
        S.ReleaseProfilePicturePath(image.asset_path);
        if (selected) {
            if (kind === s32(3)) { S.SelectSetPicture(choice); }
            else { S.SelectPicture(kind, choice); }
        }
        position += s32(1);
    }
    return y + float32((position + columns - s32(1)) / columns) * float32(84) * scale;
}

// Order: the host's Werkzeug collection, then abstract and classic, then the
// remaining unlocked app collections. Keep in step with the extent loop in
// PictureModal below.
function PictureGroups(session: Session, scale: float32, content: Rectangle, y: float32, columns: s32): void {
    let next = y;
    next = DrawPictureGroup(session, scale, content, next, columns, s32(2));
    next = DrawPictureGroup(session, scale, content, next, columns, s32(1));
    next = DrawPictureGroup(session, scale, content, next, columns, s32(0));
    for (let set = s32(1); set < Sets.PFP_SET_COUNT; set += s32(1)) {
        next = DrawPictureGroup(session, scale, content, next, columns, s32(2) + set);
    }
}

export function PictureModal(session: Session, scale: float32): void {
    if (!S.choosing_picture) { return; }
    const modal = <ResolvedModal session={session} props={{key: u64(76000), id: s32(76000),
        title: S.Label("entity.picture", "Profile picture"), bounds: ModalBounds(scale, float32(24), float32(620), float32(650)),
        scale: scale, has_right_action: true, right_label: S.Label("entity.done", "Done")}}
        children={(m: NativeModal.ModalFrameResult): void => {
            const content = m.layout.content;
            let columns = s32(content.width / (float32(76) * scale));
            if (columns < s32(3)) { columns = s32(3); }
            if (columns > s32(7)) { columns = s32(7); }
            S.ReadPictureGroups();
            let extent = float32(8) * scale;
            extent += PictureGroupHeight(scale, columns, s32(2));
            extent += PictureGroupHeight(scale, columns, s32(1));
            extent += PictureGroupHeight(scale, columns, s32(0));
            for (let set = s32(1); set < Sets.PFP_SET_COUNT; set += s32(1)) {
                extent += PictureGroupHeight(scale, columns, s32(2) + set);
            }
            const scroll = <Scroll session={session} props={{key: u64(76300), bounds: content,
                content_height: s32(extent), scroll_offset: S.picture_scroll, scale: scale}}
                children={(view: NativeScroll.ScrollResult): void => {
                    const grid: Rectangle = {x: content.x, y: content.y, width: content.width - float32(12) * scale, height: content.height};
                    PictureGroups(session, scale, grid, view.content.y, columns);
                }}/>;
            nativeSet(nativeRef(S.picture_scroll), scroll.scroll_offset);
        }}/>;
    if (modal.dismissed || modal.right_clicked) { nativeSet(nativeRef(S.choosing_picture), false); }
    if (modal.opened) { App.AppKeyboard(false); }
}
