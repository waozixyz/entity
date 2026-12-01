import * as Native from "dew_view";
import { Session } from "kryon/session";
import { Rectangle } from "kryon/geometry";
import * as NativeText from "kryon/text";
import * as Measure from "kryon/text_measure";
import { ButtonTone, ButtonEmphasis } from "kryon/control_props";
import { Text } from "kryon/tsx/text";
import { Box } from "kryon/tsx/box";
import { Button } from "kryon/tsx/button";

function Line(session: Session, key: u64, text: string, x: float32, y: float32,
    width: float32, font: s32, scale: float32, draw: boolean): float32 {
    if (text === "") { return y; }
    const height = Native.DewLineHeight(session, text, width, font);
    if (draw) {
        <Text session={session} props={{key: key, text: text, size: font,
            bounds: {x: x, y: y, width: width, height: height}, wrap: NativeText.Wrap.TextWrapAuto}}/>;
    }
    return y + height + float32(8) * scale;
}
function Action(session: Session, key: u64, label: string, bounds: Rectangle, draw: boolean): boolean {
    return draw && <Button session={session} props={{key: key, id: s32(key), label: label, bounds: bounds,
        tone: ButtonTone.ButtonToneAccent, emphasis: ButtonEmphasis.ButtonEmphasisSoft}}/>;
}

// Measurement and rendering run the same layout; measurement submits no nodes.
export function DewBalance(session: Session, props: Native.DewBalanceProps, draw: boolean = true): Native.DewBalanceResult {
    const scale = props.scale > float32(0) ? props.scale : float32(1);
    const key = props.key !== u64(0) ? props.key : u64(46000);
    const font = s32(float32(props.font > s32(0) ? props.font : s32(16)) * scale);
    const small = s32(float32(props.small_font > s32(0) ? props.small_font : s32(14)) * scale);
    const x = props.bounds.x + float32(14) * scale;
    let y = props.bounds.y + float32(14) * scale;
    const width = props.bounds.width - float32(28) * scale;
    const result: Native.DewBalanceResult = {height: float32(0), action: s32(0)};
    if (width <= float32(0)) { return result; }
    if (draw) {
        const measured = DewBalance(session, props, false);
        <Box session={session} props={{key: key, bounds: {x: props.bounds.x, y: props.bounds.y,
            width: props.bounds.width, height: measured.height - float32(8) * scale}, fill: props.fill, radius: float32(12) * scale}}/>;
    }
    y = Line(session, key + u64(1), props.title, x, y, width, font, scale, draw);
    const valueFont = s32(float32(24) * scale);
    if (props.ready && props.known) {
        let buttonWidth = float32(0);
        if (props.top_up !== "") {
            buttonWidth = float32(Measure.TextWidth(session, {text: props.top_up, size: font})) + float32(32) * scale;
            if (buttonWidth > width * float32(0.5)) { buttonWidth = width * float32(0.5); }
        }
        const textWidth = buttonWidth > float32(0) ? width - buttonWidth - float32(12) * scale : width;
        const valueHeight = Native.DewLineHeight(session, props.balance, textWidth, valueFont);
        let worthHeight = Native.DewLineHeight(session, props.worth, textWidth, small);
        if (worthHeight > float32(0)) { worthHeight += float32(2) * scale; }
        let rowHeight = float32(44) * scale;
        if (valueHeight + worthHeight > rowHeight) { rowHeight = valueHeight + worthHeight; }
        const textY = y + (rowHeight - valueHeight - worthHeight) * float32(0.5);
        Line(session, key + u64(2), props.balance, x, textY, textWidth, valueFont, scale, draw);
        if (props.worth !== "") {
            const worthY = textY + valueHeight + float32(2) * scale;
            Line(session, key + u64(3), props.worth, x, worthY, textWidth, small, scale, draw);
        }
        if (draw && props.top_up !== "" && <Button session={session} props={{key: key + u64(4), id: s32(key + u64(4)),
            label: props.top_up, bounds: {x: x + width - buttonWidth, y: y + (rowHeight - float32(44) * scale) * float32(0.5),
                width: buttonWidth, height: float32(44) * scale}, disabled: props.busy, tone: ButtonTone.ButtonToneAccent,
            emphasis: ButtonEmphasis.ButtonEmphasisSoft}}/>) { result.action = Native.DewBalanceTopUp; }
        y += rowHeight + float32(8) * scale;
        y = Line(session, key + u64(5), props.plan, x, y, width, font, scale, draw);
        if (props.has_usage) {
            let percent = props.usage_percent;
            if (percent < s32(0)) { percent = s32(0); }
            if (percent > s32(100)) { percent = s32(100); }
            if (draw) {
                const height = float32(8) * scale;
                <Box session={session} props={{key: key + u64(6), bounds: {x: x, y: y, width: width, height: height},
                    fill: props.track, radius: height * float32(0.5)}}/>;
                if (percent > s32(0)) {
                    let fill = width * float32(percent) / float32(100);
                    if (fill < height) { fill = height; }
                    const color = percent >= s32(100) ? props.danger : percent >= s32(90) ? props.warning : props.accent;
                    <Box session={session} props={{key: key + u64(7), bounds: {x: x, y: y, width: fill, height: height},
                        fill: color, radius: height * float32(0.5)}}/>;
                }
            }
            y += float32(16) * scale;
            y = Line(session, key + u64(8), props.usage, x, y, width, small, scale, draw);
        }
        const plans = props.enabled && props.plans !== "";
        if (plans && props.data !== "" && width >= float32(280) * scale) {
            const half = (width - float32(8) * scale) * float32(0.5);
            if (Action(session, key + u64(9), props.plans, {x: x, y: y, width: half, height: float32(44) * scale}, draw)) { result.action = Native.DewBalancePlans; }
            if (Action(session, key + u64(11), props.data, {x: x + half + float32(8) * scale, y: y, width: half, height: float32(44) * scale}, draw)) { result.action = Native.DewBalanceData; }
            y += float32(52) * scale;
        } else {
            if (plans) {
                if (Action(session, key + u64(9), props.plans, {x: x, y: y, width: width, height: float32(44) * scale}, draw)) { result.action = Native.DewBalancePlans; }
                y += float32(52) * scale;
            }
            if (props.data !== "") {
                if (Action(session, key + u64(11), props.data, {x: x, y: y, width: width, height: float32(44) * scale}, draw)) { result.action = Native.DewBalanceData; }
                y += float32(52) * scale;
            }
        }
        y = Line(session, key + u64(10), props.notice, x, y, width, small, scale, draw);
    } else {
        y = Line(session, key + u64(2), props.balance, x, y, width, valueFont, scale, draw);
        y = Line(session, key + u64(10), props.notice, x, y, width, small, scale, draw);
        if (props.data !== "") {
            if (Action(session, key + u64(11), props.data, {x: x, y: y, width: width, height: float32(44) * scale}, draw)) { result.action = Native.DewBalanceData; }
            y += float32(52) * scale;
        }
    }
    result.height = y - props.bounds.y + float32(20) * scale;
    return result;
}
