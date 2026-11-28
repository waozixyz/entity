import * as S from "entity";
import * as Management from "management";
import { Session } from "kryon/session";
import { ListRow } from "ui_controls";

export function Choices(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    if (S.CanManage(Management.ACCOUNT_CONTINUE)) {
        const row = ListRow(session, scale, s32(8801), S.ContinueLabel(), "", x, y, width);
        y = row.y;
        if (row.pressed) { S.Manage("continue"); }
    }
    if (S.CanManage(Management.ACCOUNT_IMPORT) || S.CanManage(Management.ACCOUNT_PASTE) || S.CanManage(Management.ACCOUNT_DRIVE)) {
        const row = ListRow(session, scale, s32(821), S.Label("entity.sign_in", "Sign in"), "", x, y, width);
        y = row.y;
        if (row.pressed) { S.OpenManagement(S.PAGE_IMPORT); }
    }
    if (S.CanManage(Management.ACCOUNT_CREATE)) {
        const row = ListRow(session, scale, s32(820), S.Label("entity.create_account", "Create account"), "", x, y, width);
        y = row.y;
        if (row.pressed) { S.Manage("create"); }
    }
    if (S.CanManage(Management.ACCOUNT_LINK)) {
        const row = ListRow(session, scale, s32(822), S.Label("entity.link_device", "Link a device"), "", x, y, width);
        y = row.y;
        if (row.pressed) { S.OpenManagement(S.PAGE_LINK); }
    }
    return y;
}
