// Friends and requests use native snapshots; this file owns their composition
// and event wiring, including the existing stable control IDs.
import * as S from "entity";
import { Session } from "kryon/session";
import { Rectangle } from "kryon/geometry";
import { TextUntilNul } from "std/text_buffer";
import { Image } from "kryon/tsx/image";
import { Wurm } from "leaderboard_view_ui";
import { Choices } from "sign_in_choices_ui";
import { TextLine, Muted, Paragraph, WideButton, EditField, Action } from "ui_controls";

function FriendRow(session: Session, scale: float32, index: s32, busy: boolean,
    x: float32, y: float32, width: float32): void {
    const friend: S.FriendEntry = S.FriendEntryAt(index);
    let bounds: Rectangle = {x: x, y: y, width: float32(44) * scale, height: float32(44) * scale};
    const hasPicture = friend.abstract >= s32(0) || friend.picture >= s32(0);
    if (hasPicture) {
        const image = friend.abstract >= s32(0) ? S.AbstractPicture(friend.abstract, bounds) : S.Picture(friend.picture, bounds);
        <Image session={session} props={image}/>;
        S.FriendPictureRelease(image.asset_path);
    }
    if (friend.wurm) {
        if (hasPicture) {
            bounds = {x: x + float32(24) * scale, y: y + float32(24) * scale,
                width: float32(24) * scale, height: float32(24) * scale};
        }
        Wurm(session, u64(s32(63000) + index * s32(10)), friend.skin, bounds);
    }
    if (Action(session, s32(60100) + index * s32(4), TextUntilNul(nativeSlice(friend.name)),
        {x: x + float32(52) * scale, y: y, width: width - float32(152) * scale, height: float32(44) * scale})) {
        S.FriendOpenPublicId(TextUntilNul(nativeSlice(friend.id)));
    }
    if (!busy && Action(session, s32(60101) + index * s32(4),
        S.Label(friend.confirming ? "entity.confirm" : "profile_remove_friend", friend.confirming ? "Confirm" : "Remove"),
        {x: x + width - float32(96) * scale, y: y, width: float32(96) * scale, height: float32(44) * scale})) {
        S.FriendRemove(TextUntilNul(nativeSlice(friend.id)));
    }
}

function RequestRow(session: Session, scale: float32, direction: s32, index: s32,
    busy: boolean, x: float32, y: float32, width: float32): float32 {
    const request: S.FriendRequest = S.FriendRequestAt(direction, index);
    if (!request.pending) { return y; }
    const key = s32(61000) + direction * s32(1000) + index * s32(4);
    const name = TextUntilNul(nativeSlice(request.name));
    const id = TextUntilNul(nativeSlice(request.id));
    if (request.incoming) {
        TextLine(session, scale, u64(key), name, x, y, width);
        y += float32(36) * scale;
        if (!busy) {
            const half = (width - float32(8) * scale) * float32(0.5);
            if (Action(session, key + s32(1), S.Label("profile_accept_friend", "Accept"),
                {x: x, y: y, width: half, height: float32(44) * scale})) { S.FriendAction("accept", id); }
            if (Action(session, key + s32(2), S.Label("profile_decline_friend", "Decline"),
                {x: x + half + float32(8) * scale, y: y, width: half, height: float32(44) * scale})) {
                S.FriendAction("decline", id);
            }
            y += float32(56) * scale;
        }
    } else {
        const cancelWidth = float32(72) * scale;
        const contentWidth = width - cancelWidth - float32(16) * scale;
        const statusWidth = contentWidth * float32(0.5);
        TextLine(session, scale, u64(key), name, x, y + float32(8) * scale,
            contentWidth - statusWidth - float32(8) * scale);
        Muted(session, scale, u64(key + s32(3)), S.Label("profile_request_sent", "Request sent"),
            x + contentWidth - statusWidth, y + float32(8) * scale, statusWidth);
        if (!busy && Action(session, key + s32(2), S.Label("entity.cancel", "Cancel"),
            {x: x + width - cancelWidth, y: y, width: cancelWidth, height: float32(44) * scale})) {
            S.FriendAction("decline", id);
        }
        y += float32(56) * scale;
    }
    return y;
}

export function FriendsPage(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    if (!nativeRef(S.management).account) { return Choices(session, scale, x, y, width); }
    const frame: S.FriendsFrame = S.FriendsPrepare();
    if (!frame.valid) { return y; }
    EditField(session, scale, s32(2), S.Label("profile_friend_target", "Username or public ID"),
        {x: x, y: y, width: width, height: float32(48) * scale}, s32(128));
    y += float32(60) * scale;
    if (!frame.busy) {
        const add = WideButton(session, scale, s32(60000), S.Label("profile_add_friend", "Add friend"), x, y, width, true);
        y = add.y;
        if (add.pressed) { S.FriendAdd(); }
    }
    const refresh = WideButton(session, scale, s32(60001), S.Label("entity.refresh", "Refresh"), x, y, width);
    y = refresh.y;
    if (refresh.pressed) { S.FriendsRefresh(); }
    if (frame.busy) {
        Muted(session, scale, u64(60002), S.Label("entity.working", "Working…"), x, y, width);
        y += float32(32) * scale;
    }
    if (frame.error) {
        Paragraph(session, scale, u64(60003), S.Label("profile_friends_error", "Could not update friends. Check the connection and try again."),
            x, y, width, float32(56));
        y += float32(64) * scale;
    }
    if (frame.count === s32(0) && !frame.busy) {
        Muted(session, scale, u64(60004), S.Label("profile_no_friends", "No friends yet."), x, y, width);
        y += float32(36) * scale;
    }
    for (let index = s32(0); index < frame.count && index < s32(128); index += s32(1)) {
        FriendRow(session, scale, index, frame.busy, x, y, width);
        y += float32(56) * scale;
    }
    for (let direction = s32(0); direction < s32(2); direction += s32(1)) {
        const count = direction === s32(0) ? frame.incoming : frame.outgoing;
        for (let index = s32(0); index < count && index < s32(128); index += s32(1)) {
            y = RequestRow(session, scale, direction, index, frame.busy, x, y, width);
        }
    }
    return y;
}
