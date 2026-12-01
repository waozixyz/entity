import * as S from "achievement_toast";
import { Session } from "kryon/session";
import { Rectangle } from "kryon/geometry";
import * as NativeText from "kryon/text";
import { Text } from "kryon/tsx/text";
import { Box } from "kryon/tsx/box";
import { Button } from "kryon/tsx/button";
import { SvgIcon } from "kryon/tsx/svg_icon";
import { TextUntilNul } from "std/text_buffer";

// The toast pointer stays native property; this composition only reads it and
// reports whether it still shows and whether the click closed it.
export function Toast(session: Session, toast: NativeRef<S.AchievementToast>, props: S.AchievementToastProps): S.AchievementToastResult {
    const result: S.AchievementToastResult = {showing: false, close: false};
    if (!toast.active) { return result; }
    const seconds = props.seconds > float64(0) ? props.seconds : float64(S.AchievementToastSeconds);
    if (props.now < toast.shown_at || props.now - toast.shown_at >= seconds) {
        result.close = true;
        return result;
    }
    const scale = props.scale > float32(0) ? props.scale : float32(1);
    const key = props.key !== u64(0) ? props.key : u64(47000);
    const margin = float32(12) * scale;
    let width = float32(300) * scale;
    if (width > props.viewport.width - margin * float32(2)) { width = props.viewport.width - margin * float32(2); }
    if (width < float32(160) * scale) { result.showing = true; return result; }
    const height = float32(64) * scale;
    const bounds: Rectangle = {x: props.viewport.x + props.viewport.width - width - margin,
        y: props.viewport.y + props.top + margin, width: width, height: height};
    <Box session={session} props={{key: key, bounds: bounds, fill: props.fill, border: props.border, radius: float32(14) * scale}}/>;
    let textX = bounds.x + float32(12) * scale;
    if (!props.plain) {
        const badge = float32(40) * scale;
        const badgeX = bounds.x + float32(12) * scale;
        const badgeY = bounds.y + (height - badge) * float32(0.5);
        <Box session={session} props={{key: key + u64(1), bounds: {x: badgeX, y: badgeY, width: badge, height: badge},
            fill: props.accent, radius: badge * float32(0.5)}}/>;
        const shape = TextUntilNul(nativeSlice(toast.icon));
        if (shape !== "") {
            const icon = float32(24) * scale;
            <SvgIcon session={session} props={{shape: shape, color: {r: u8(255), g: u8(255), b: u8(255), a: u8(255)},
                bounds: {x: badgeX + (badge - icon) * float32(0.5), y: badgeY + (badge - icon) * float32(0.5), width: icon, height: icon}}}/>
        }
        textX = badgeX + badge + float32(12) * scale;
    }
    const textWidth = bounds.x + width - float32(12) * scale - textX;
    <Text session={session} props={{key: key + u64(2), text: TextUntilNul(nativeSlice(toast.label)), disabled: true,
        bounds: {x: textX, y: bounds.y + float32(10) * scale, width: textWidth, height: float32(18) * scale},
        size: s32(float32(12) * scale), wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
    <Text session={session} props={{key: key + u64(3), text: TextUntilNul(nativeSlice(toast.title)),
        bounds: {x: textX, y: bounds.y + float32(30) * scale, width: textWidth, height: float32(24) * scale},
        size: s32(float32(16) * scale), wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
    if (<Button session={session} props={{key: key + u64(4), id: s32(key + u64(4)), bounds: bounds,
        label: TextUntilNul(nativeSlice(toast.title)), invisible: true}}/>) { result.close = true; }
    result.showing = true;
    return result;
}
