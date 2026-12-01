import * as S from "entity";
import { ENTITY_NODE_LIMIT } from "model";
import { Session } from "kryon/session";
import { Toggle } from "kryon/tsx/toggle";
import { TextLine, Muted, WideButton, EditField, ListRow } from "ui_controls";

export function NodesPage(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    if (!S.AnyNodeConnected()) {
        Muted(session, scale, u64(850), S.Label("entity.not_connected", "Not connected to a node"), x + float32(4) * scale, y, width);
        y += float32(36) * scale;
    }
    for (let index = s32(0); index < nativeRef(S.state).node_count; index += s32(1)) {
        const value = nativeRef(S.state).preferred === index ? S.Label("entity.default", "Default") : "";
        const row = ListRow(session, scale, s32(851) + index, S.NodeHost(S.NodeAddress(index)), value, x, y, width,
            S.NodeConnected(index) ? s32(1) : s32(2));
        y = row.y;
        if (row.pressed) { S.OpenProfileNode(index); }
    }
    y += float32(8) * scale;
    if (nativeRef(S.state).node_count < ENTITY_NODE_LIMIT) {
        const add = WideButton(session, scale, s32(860), S.Label("entity.add_node", "Add node"), x, y, width, false, true);
        y = add.y;
        if (add.pressed) { S.OpenAddNode(); }
    }
    return y;
}

export function NodePage(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    const index = S.node_open;
    if (index < s32(0) || index >= nativeRef(S.state).node_count) { S.ManagementBack(); return y; }
    {
        const address = S.NodeAddress(index);
        Muted(session, scale, u64(861), address, x, y, width);
        y += float32(32) * scale;
        const status = S.NodeConnected(index) ? S.Label("entity.connected", "Connected") : S.Label("entity.not_connected_short", "Not connected");
        TextLine(session, scale, u64(862), status, x, y, width);
        y += float32(36) * scale;
        const node = S.ProfileNodeInfo(address);
        if (nativeRef(S.state).show_storage && node.known) {
            Muted(session, scale, u64(863), S.StorageUsageLabel(node.used, node.limit), x, y, width);
            y += float32(32) * scale;
        }
        if (nativeRef(S.state).show_storage && node.media_supported) {
            const label = S.Label("entity.node_media", "Upload photos and videos");
            TextLine(session, scale, u64(864), label, x, y + float32(10) * scale, width - float32(80) * scale, s32(15));
            const result = <Toggle session={session} props={{key: u64(865), id: s32(865),
                bounds: {x: x + width - float32(64) * scale, y: y, width: float32(64) * scale, height: float32(40) * scale},
                label: label, value: node.media, disabled: nativeRef(S.management).busy || S.ManagementWaiting()}}/>;
            if (result.changed) { S.Manage("media", "", address, result.value ? s32(1) : s32(0)); }
            y += float32(56) * scale;
        }
    }
    y += float32(8) * scale;
    if (nativeRef(S.state).preferred === index) {
        Muted(session, scale, u64(866), S.Label("entity.default_node", "This is your default node"), x, y, width);
        y += float32(40) * scale;
    } else {
        const choose = WideButton(session, scale, s32(867), S.Label("entity.make_default", "Make default"), x, y, width, true);
        y = choose.y;
        if (choose.pressed) { S.MakeDefaultNode(); }
    }
    if (nativeRef(S.state).node_count > s32(1)) {
        const remove = WideButton(session, scale, s32(868), S.Label("entity.remove", "Remove node"), x, y, width, false, true, true);
        y = remove.y;
        if (remove.pressed) { S.RemoveProfileNode(); }
    }
    return y;
}

export function AddNodePage(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    const field = EditField(session, scale, s32(2), S.Label("entity.node_address", "Node address"),
        {x: x, y: y, width: width, height: float32(48) * scale}, s32(255));
    const add = WideButton(session, scale, s32(870), S.Label("entity.add", "Add"), x, y + float32(64) * scale, width, true);
    if (field.finished || add.pressed) { S.SubmitProfileNode(); }
    return add.y;
}
