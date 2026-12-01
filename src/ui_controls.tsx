// Shared presentation controls. Native field storage and actions stay in Entity.
import * as S from "entity";
import * as App from "kryon/app_context";
import { ThemeOr } from "profile_theme";
import { Box } from "kryon/tsx/box";
import { SvgIcon } from "kryon/tsx/svg_icon";
import { Session } from "kryon/session";
import { Rectangle } from "kryon/geometry";
import * as NativeText from "kryon/text";
import * as NativeTextField from "kryon/text_field";
import { CompositionPhase } from "kryon/text_input";
import { TextAlign } from "kryon/text_align";
import { ButtonTone, ButtonEmphasis } from "kryon/control_props";
import { Text } from "kryon/tsx/text";
import { Button } from "kryon/tsx/button";
import { ControlledTextField } from "kryon/tsx/text_field";

export interface Row { pressed: boolean; y: float32; }
export interface FieldOutcome { finished: boolean; changed: boolean; }

export function TextLine(session: Session, scale: float32, key: u64, text: string,
    x: float32, y: float32, width: float32, font: s32 = s32(16)): void {
    <Text session={session} props={{key: key, text: text,
        bounds: {x: x, y: y, width: width,
            height: (font > s32(20) ? float32(font) * float32(1.4) : float32(28)) * scale},
        size: s32(float32(font) * scale), wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
}

export function Muted(session: Session, scale: float32, key: u64, text: string, x: float32, y: float32,
    width: float32, font: s32 = s32(14), align: TextAlign = TextAlign.TextAlignStart): void {
    <Text session={session} props={{key: key, text: text,
        bounds: {x: x, y: y, width: width, height: float32(24) * scale},
        size: s32(float32(font) * scale), wrap: NativeText.Wrap.TextWrapEllipsis,
        align: align, disabled: true}}/>;
}

export function Paragraph(session: Session, scale: float32, key: u64, text: string, x: float32, y: float32,
    width: float32, height: float32, font: s32 = s32(14)): void {
    <Text session={session} props={{key: key, text: text,
        bounds: {x: x, y: y, width: width, height: height * scale},
        size: s32(float32(font) * scale), wrap: NativeText.Wrap.TextWrapAuto}}/>;
}

// A full-width button: filled for the page's main action, soft otherwise,
// plain text for quiet and dangerous actions.
export function WideButton(session: Session, scale: float32, id: s32, label: string, x: float32, y: float32,
    width: float32, filled: boolean = false, quiet: boolean = false, danger: boolean = false): Row {
    const pressed = <Button session={session} props={{key: u64(id), id: id,
        bounds: {x: x, y: y, width: width, height: float32(48) * scale}, label: label, selected: filled,
        tone: danger ? ButtonTone.ButtonToneDanger : filled ? ButtonTone.ButtonToneAccent : ButtonTone.ButtonToneNeutral,
        emphasis: filled ? ButtonEmphasis.ButtonEmphasisFilled
            : quiet || danger ? ButtonEmphasis.ButtonEmphasisGhost : ButtonEmphasis.ButtonEmphasisSoft}}/>;
    return {pressed: pressed, y: y + float32(60) * scale};
}

// One editable field. The caret lives in the native field table and the text
// in its owning native buffer; this only mirrors them through the checked
// widget and hands edits back for the same byte surgery as before.
export function EditField(session: Session, scale: float32, index: s32, label: string, bounds: Rectangle,
    maximum: s32, secure: boolean = false): FieldOutcome {
    const field = S.FieldOf(index);
    let props: NativeTextField.Props = {key: u64(s32(100) + index), focus_id: s32(100) + index,
        bounds: bounds, label: label, scale: scale,
        placeholder: index === s32(0) ? S.Label("entity.name_placeholder", "Your name") : label,
        value: S.FieldText(index), cursor: field.cursor,
        anchor: field.anchor, scroll_x: field.scroll_x, focused: field.focused,
        max_bytes: S.FieldMaxBytes(index), max_codepoints: maximum, secure: secure,
        display_value: "", clear_label: "",
        composition: {active: false, text: "", cursor: s32(0), selection_length: s32(0)},
        id: s32(0), class_name: s32(0), numeric: false, read_only: false, disabled: false,
        input: {text: "", paste_text: "",
            composition_event: {phase: CompositionPhase.CompositionNone, text: "", cursor: s32(0), selection_length: s32(0)},
            left: false, right: false, home: false, end: false, shift: false, backspace: false,
            delete_forward: false, select_all: false, copy: false, cut: false, paste: false,
            commit: false, escape: false, focus: false, blur: false},
        capture_tab: false};
    if (secure) { props.display_value = S.FieldMasked(index); }
    if (field.focused) { props.input = App.AppFieldInput(); }
    const result = <ControlledTextField session={session} props={props}/>;
    let changed = false;
    if (result.edit.changed) {
        changed = S.FieldEditApply(index, result.edit.start, result.edit.end, result.edit.replacement);
    }
    if (result.clipboard_write) { App.ClipboardCopy(result.clipboard_text, s32(0)); }
    const finished = result.committed || (field.focused && !result.focused);
    S.FieldEnd(index, result.cursor, result.anchor, result.scroll_x, result.focused && !result.escaped);
    return {finished: finished, changed: changed};
}

export function Action(session: Session, id: s32, label: string, bounds: Rectangle,
    selected: boolean = false, danger: boolean = false): boolean {
    return <Button session={session} props={{key: u64(id), id: id, bounds: bounds,
        label: label, selected: selected, fit_content: true,
        tone: danger ? ButtonTone.ButtonToneDanger : selected ? ButtonTone.ButtonToneAccent : ButtonTone.ButtonToneNeutral,
        emphasis: selected ? ButtonEmphasis.ButtonEmphasisFilled : ButtonEmphasis.ButtonEmphasisSoft}}/>;
}

export function ListRow(session: Session, scale: float32, id: s32, label: string, value: string,
    x: float32, y: float32, width: float32, dot: s32 = s32(0), icon: string = "",
    subtitle: string = "", danger: boolean = false): Row {
    const height = (subtitle === "" ? float32(60) : float32(76)) * scale;
    const pressed = <Button session={session} props={{key: u64(id), id: id,
        bounds: {x: x, y: y, width: width, height: height}, label: label, invisible: true,
        tone: danger ? ButtonTone.ButtonToneDanger : ButtonTone.ButtonToneNeutral}}/>;
    const color = danger ? ThemeOr("danger", u32(0xe78a86ff), u32(0xb53e38ff))
        : ThemeOr("text", u32(0xe5eef3ff), u32(0x203b4bff));
    <SvgIcon session={session} props={{shape: icon === "" ? S.ProfileRowShape(id) : icon, color: color,
        bounds: {x: x + float32(4) * scale, y: y + float32(16) * scale, width: float32(24) * scale, height: float32(24) * scale}}}/>;
    let left = x + float32(44) * scale;
    if (dot !== s32(0)) {
        <Box session={session} props={{key: u64(id + s32(31000)),
            bounds: {x: left, y: y + float32(23) * scale, width: float32(10) * scale, height: float32(10) * scale},
            radius: float32(5) * scale,
            fill: dot === s32(1) ? ThemeOr("accent", u32(0x49a68eff), u32(0x298a71ff))
                : ThemeOr("border", u32(0x34514aff), u32(0xc9d6d1ff))}}/>;
        left += float32(22) * scale;
    }
    let labelWidth = x + width - float32(32) * scale - left;
    if (value !== "") { labelWidth *= float32(0.55); }
    TextLine(session, scale, u64(id + s32(32000)), label, left,
        y + (subtitle === "" ? float32(16) : float32(8)) * scale, labelWidth);
    if (subtitle !== "") {
        Muted(session, scale, u64(id + s32(35000)), subtitle, left, y + float32(36) * scale,
            width - float32(76) * scale, s32(13));
    }
    if (value !== "") {
        Muted(session, scale, u64(id + s32(33000)), value, left + labelWidth, y + float32(16) * scale,
            x + width - float32(32) * scale - (left + labelWidth), s32(14), TextAlign.TextAlignEnd);
    }
    <SvgIcon session={session} props={{shape: "S1.7rr:M9 5L16 12L9 19", color: color,
        bounds: {x: x + width - float32(24) * scale, y: y + float32(18) * scale, width: float32(20) * scale, height: float32(20) * scale}}}/>;
    <Box session={session} props={{key: u64(id + s32(36000)),
        bounds: {x: x + float32(44) * scale, y: y + height, width: width - float32(44) * scale, height: float32(1)},
        fill: ThemeOr("border", u32(0x34514aff), u32(0xdde7e3ff))}}/>;
    return {pressed: pressed, y: y + height + float32(8) * scale};
}
