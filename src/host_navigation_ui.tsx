// Navigation around the portable profile belongs to the host's draw session.
// Account state, save refusal and route changes remain in the native host.
import { Session } from "kryon/session";
import { Rectangle } from "kryon/geometry";
import { ColorFromPacked } from "kryon/drawing_props";
import { Box } from "kryon/tsx/box";
import { Text } from "kryon/tsx/text";
import { Button } from "kryon/tsx/button";

export function EntityCanvasBack(session: Session, bounds: Rectangle): boolean {
    return <Button session={session} props={{key: u64(49001), id: s32(49001), label: "‹",
        bounds: {x: bounds.x + float32(8), y: bounds.y + float32(6), width: float32(76), height: float32(44)}}}/>;
}

export function EntityBrowserBackground(session: Session, viewport: Rectangle, background: u32): void {
    <Box session={session} props={{key: u64(49003), fill: ColorFromPacked(background),
        bounds: {x: viewport.x, y: viewport.y, width: viewport.width, height: float32(56)}}}/>;
}

export function EntityBrowserHeader(session: Session, viewport: Rectangle): boolean {
    <Text session={session} props={{key: u64(49002), text: "Profile", size: s32(20),
        bounds: {x: float32(100), y: float32(12), width: viewport.width - float32(200), height: float32(36)}}}/>;
    return <Button session={session} props={{key: u64(49001), id: s32(49001), label: "Back",
        bounds: {x: float32(8), y: float32(6), width: float32(76), height: float32(44)}}}/>;
}
