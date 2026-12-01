import * as S from "entity";
import * as Packs from "dew_packs";
import * as Dew from "dew_model";
import { REFERRAL_SERVICE } from "referral_model";
import * as App from "kryon/app_context";
import * as NativeScroll from "kryon/scroll";
import * as NativeText from "kryon/text";
import { Session } from "kryon/session";
import { Rectangle } from "kryon/geometry";
import { TextAlign } from "kryon/text_align";
import { SemanticKind } from "kryon/semantic";
import { TextWidth, TextHeight } from "kryon/text_measure";
import { ColorFromPacked } from "kryon/drawing_props";
import { ButtonTone, ButtonEmphasis } from "kryon/control_props";
import { ThemeOr } from "profile_theme";
import { TextUntilNul } from "std/text_buffer";
import { Box } from "kryon/tsx/box";
import { Button } from "kryon/tsx/button";
import { Scroll } from "kryon/tsx/scroll";
import { SvgIcon } from "kryon/tsx/svg_icon";
import { Text } from "kryon/tsx/text";
import { DewBalance } from "dew_view_ui";
import { ConnectionCode } from "profile_modal_ui";
import { Action, EditField, Paragraph, TextLine, WideButton } from "ui_controls";

export function ProfileDewBalance(session: Session, scale: float32, x: float32, y: float32, width: float32): float32 {
    const result = DewBalance(session, S.ProfileDewProps(x, y, width, scale));
    S.ProfileDewAction(result.action);
    return result.height;
}

function FundingCode(session: Session, scale: float32, address: string, uri: string, x: float32, y: float32, width: float32): float32 {
    const side = ConnectionCode(session, scale, uri, x, y, width);
    if (side > float32(0)) { y += side + float32(16) * scale; }
    const font = s32(float32(14) * scale);
    const ranges: [NativeText.Range] = [{start: s32(0), end: s32(0)}];
    const props: NativeText.Props = {key: u64(45009), text: S.WrappedCode(session, address, width - float32(16) * scale, font),
        bounds: {x: x + float32(8) * scale, y: y, width: width - float32(16) * scale, height: float32(0)},
        size: font, align: TextAlign.TextAlignCenter, vertical_align: TextAlign.TextAlignStart, wrap: NativeText.Wrap.TextWrapAuto,
        fallback_font: s32(0), style_kind: s32(0), id: s32(0), semantic_kind: SemanticKind.SemanticNone,
        heading_level: s32(0), class_name: s32(0), disabled: false, selectable: false, strikethrough: false,
        strong: nativeSlice(ranges, s32(0), s32(0)), typing: false, typed: s32(0),
        links: nativeSlice(ranges, s32(0), s32(0)), typeface: "", line_gap: s32(0),
        rotation: float32(0), origin: {x: float32(0), y: float32(0)}};
    props.bounds.height = float32(TextHeight(session, props)) + float32(8) * scale;
    <Text session={session} props={props}/>;
    y += props.bounds.height + float32(12) * scale;
    if (Action(session, s32(45010), S.Label("entity.copy_address", "Copy address"),
        {x: x, y: y, width: width, height: float32(44) * scale})) { App.ClipboardCopy(address, s32(0)); }
    return y + float32(56) * scale;
}

function Drops(session: Session, scale: float32, key: s32, count: s32, x: float32, y: float32, width: float32): void {
    const drop = float32(30) * scale;
    const step = drop * float32(0.62);
    const pile = step * float32(count - s32(1)) + drop;
    const left = x + (width - pile) * float32(0.5);
    for (let index = s32(0); index < count; index += s32(1)) {
        const top = y + (count === s32(1) ? float32(3) : index % s32(2) === s32(0) ? float32(6) : float32(0)) * scale;
        const cx = left + float32(index) * step;
        <Box session={session} props={{key: u64(key + index * s32(2)), bounds: {x: cx, y: top, width: drop, height: drop},
            fill: ThemeOr("accent", u32(0x49a68eff), u32(0x298a71ff)),
            border: ThemeOr("surface", u32(0x1c3330ff), u32(0xffffffff)), radius: drop * float32(0.5)}}/>;
        <SvgIcon session={session} props={{shape: S.DEW_DROP, color: ColorFromPacked(u32(0xffffffff)),
            bounds: {x: cx + drop * float32(0.22), y: top + drop * float32(0.2), width: drop * float32(0.56), height: drop * float32(0.6)}}}/>;
    }
}

function PackCard(session: Session, scale: float32, key: s32, title: string, subtitle: string, drops: s32,
    price: string, badge: string, bounds: Rectangle, chosen: boolean, enabled: boolean): boolean {
    const accent = ThemeOr("accent", u32(0x49a68eff), u32(0x298a71ff));
    if (chosen) {
        <Box session={session} props={{key: u64(key), bounds: {x: bounds.x - float32(2) * scale, y: bounds.y - float32(2) * scale,
            width: bounds.width + float32(4) * scale, height: bounds.height + float32(4) * scale}, fill: accent, radius: float32(16) * scale}}/>;
    }
    <Box session={session} props={{key: u64(key + s32(1)), bounds: bounds, fill: ThemeOr("surface", u32(0x1c3330ff), u32(0xffffffff)),
        border: ThemeOr("border", u32(0x34514aff), u32(0xc9d6d1ff)), radius: float32(14) * scale}}/>;
    const titleY = (drops > s32(0) ? float32(58) : float32(18)) * scale;
    if (drops > s32(0)) { Drops(session, scale, key + s32(10), drops, bounds.x, bounds.y + float32(16) * scale, bounds.width); }
    <Text session={session} props={{key: u64(key + s32(2)), text: title,
        bounds: {x: bounds.x + float32(6) * scale, y: bounds.y + titleY, width: bounds.width - float32(12) * scale, height: float32(36) * scale},
        size: s32(float32(26) * scale), align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
    <Text session={session} props={{key: u64(key + s32(3)), text: subtitle,
        bounds: {x: bounds.x + float32(6) * scale, y: bounds.y + float32(94) * scale, width: bounds.width - float32(12) * scale, height: float32(22) * scale},
        size: s32(float32(13) * scale), align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
    if (badge !== "") {
        let badgeWidth = float32(TextWidth(session, {text: badge, size: s32(float32(12) * scale)})) + float32(16) * scale;
        if (badgeWidth > bounds.width - float32(12) * scale) { badgeWidth = bounds.width - float32(12) * scale; }
        const badgeX = bounds.x + bounds.width - badgeWidth - float32(6) * scale;
        <Box session={session} props={{key: u64(key + s32(4)), bounds: {x: badgeX, y: bounds.y - float32(9) * scale, width: badgeWidth, height: float32(22) * scale},
            fill: ThemeOr("canvas", u32(0x142724ff), u32(0xeef4f2ff)), border: accent, radius: float32(11) * scale}}/>;
        <Text session={session} props={{key: u64(key + s32(5)), text: badge,
            bounds: {x: badgeX, y: bounds.y - float32(7) * scale, width: badgeWidth, height: float32(18) * scale},
            size: s32(float32(12) * scale), align: TextAlign.TextAlignCenter, wrap: NativeText.Wrap.TextWrapEllipsis}}/>;
    }
    return <Button session={session} props={{key: u64(key + s32(6)), id: key + s32(6), label: price,
        bounds: {x: bounds.x + float32(10) * scale, y: bounds.y + bounds.height - float32(56) * scale,
            width: bounds.width - float32(20) * scale, height: float32(44) * scale},
        disabled: !enabled, selected: chosen, tone: ButtonTone.ButtonToneAccent,
        emphasis: chosen ? ButtonEmphasis.ButtonEmphasisFilled : ButtonEmphasis.ButtonEmphasisSoft}}/>;
}

function CardBounds(scale: float32, index: s32, x: float32, y: float32, width: float32): Rectangle {
    const columns = width >= float32(520) * scale ? s32(3) : s32(2);
    const gap = float32(12) * scale;
    const card = (width - gap * float32(columns - s32(1))) / float32(columns);
    return {x: x + float32(index % columns) * (card + gap),
        y: y + float32(index / columns) * (float32(S.DEW_CARD_HEIGHT) * scale + gap), width: card, height: float32(S.DEW_CARD_HEIGHT) * scale};
}

function GridHeight(scale: float32, count: s32, width: float32): float32 {
    const columns = width >= float32(520) * scale ? s32(3) : s32(2);
    const rows = (count + columns - s32(1)) / columns;
    return float32(rows) * (float32(S.DEW_CARD_HEIGHT) * scale + float32(12) * scale) + float32(12) * scale;
}

function PlayPacks(session: Session, scale: float32, frame: S.DewShopFrame, x: float32, y: float32, width: float32): float32 {
    for (let index = s32(0); index < frame.product_count; index += s32(1)) {
        const product = S.DewShopProductAt(index);
        if (PackCard(session, scale, s32(45100) + index * s32(30), S.DewCountLabel(s64(product.size)), "Dew",
            Packs.DewPackIndex(s64(product.size)) + s32(1), TextUntilNul(nativeSlice(product.price)), S.DewSavingsLabel(product.savings, product.best),
            CardBounds(scale, index, x, y + float32(10) * scale, width), false, !frame.busy)) {
            S.DewCommand("play", frame.sequence, TextUntilNul(nativeSlice(product.id)));
        }
    }
    if (frame.product_count > s32(0)) { y += GridHeight(scale, frame.product_count, width) + float32(10) * scale; }
    if (frame.savings_shown) {
        Paragraph(session, scale, u64(45057), S.Label("profile_dew_play_comparison", "Savings per Dew compared with the 10 Dew pack."), x, y, width, float32(48));
        y += float32(56) * scale;
    }
    if (S.dew_shop_play_message !== "") {
        Paragraph(session, scale, u64(45056), S.dew_shop_play_message, x, y, width, float32(64));
        y += float32(72) * scale;
    }
    return y;
}

function Payment(session: Session, scale: float32, frame: S.DewShopFrame, chosen: s64, atomic: s64,
    x: float32, y: float32, width: float32): float32 {
    const top = y;
    <Box session={session} props={{key: u64(45072), bounds: {x: x, y: y, width: width, height: S.dew_panel_height},
        fill: ThemeOr("surface", u32(0x1c3330ff), u32(0xffffffff)), border: ThemeOr("border", u32(0x34514aff), u32(0xc9d6d1ff)), radius: float32(14) * scale}}/>;
    x += float32(16) * scale;
    width -= float32(32) * scale;
    y += float32(16) * scale;
    TextLine(session, scale, u64(45073), S.DewPaymentTitle(chosen, S.DewDecimal(atomic, s64(Packs.DewPiconero), "XMR")), x, y, width, s32(20));
    y += float32(36) * scale;
    Paragraph(session, scale, u64(45074), S.Label("entity.dew_send_monero", "Send this amount of Monero to your Dew address. Any Monero that arrives becomes Dew at the node's rate."), x, y, width, float32(48));
    y += float32(56) * scale;
    const address = TextUntilNul(nativeSlice(frame.funding.address));
    y = FundingCode(session, scale, address, S.DewPaymentUri(address, atomic), x, y, width);
    Paragraph(session, scale, u64(45014), S.DewFundingLabel(frame.funding.minimum, frame.funding.confirmations), x, y, width, float32(40));
    y += float32(48) * scale;
    const least = Packs.DewOtherCoinMinimum(frame.funding.atomic, frame.funding.units);
    if (least > s64(0) && chosen >= least) {
        const label = S.DewFill(S.Label("entity.dew_other_coin", "Buy %1 Dew with another coin"), S.DewCountLabel(chosen));
        if (<Button session={session} props={{key: u64(45075), id: s32(45075), label: label,
            bounds: {x: x, y: y, width: width, height: float32(44) * scale}, tone: ButtonTone.ButtonToneAccent,
            emphasis: ButtonEmphasis.ButtonEmphasisSoft}}/>) { S.DewOpenOtherCoin(chosen); }
        y += float32(56) * scale;
    } else if (least > s64(0)) {
        Paragraph(session, scale, u64(45076), S.DewOtherCoinLabel(least), x, y, width, float32(40));
        y += float32(48) * scale;
    }
    y += float32(4) * scale;
    nativeSet(nativeRef(S.dew_panel_height), y - top);
    return y + float32(16) * scale;
}

function MoneroPacks(session: Session, scale: float32, frame: S.DewShopFrame, x: float32, y: float32, width: float32): float32 {
    S.DewShopRequestAddress(frame);
    const funding = frame.funding;
    for (let index = s32(0); index < s32(Packs.DewPackCount); index += s32(1)) {
        const dew = nativeSlice(Packs.DewPackSizes)[index];
        const atomic = frame.funded ? Packs.DewPackAtomic(dew, funding.atomic, funding.units) : s64(-1);
        const price = atomic > s64(0) ? S.DewDecimal(atomic, s64(Packs.DewPiconero), "XMR") : "… XMR";
        if (PackCard(session, scale, s32(45100) + index * s32(30), S.DewCountLabel(dew), "Dew", index + s32(1), price, "",
            CardBounds(scale, index, x, y + float32(10) * scale, width), S.dew_choice === index, atomic >= funding.minimum && atomic > s64(0))) {
            S.ChooseDewPack(index);
        }
    }
    const customBounds = CardBounds(scale, s32(Packs.DewPackCount), x, y + float32(10) * scale, width);
    const custom = Packs.DewPackTyped(S.FieldText(s32(6)));
    const customAtomic = frame.funded && custom > s64(0) ? Packs.DewPackAtomic(custom, funding.atomic, funding.units) : s64(-1);
    const customPrice = customAtomic > s64(0) ? S.DewDecimal(customAtomic, s64(Packs.DewPiconero), "XMR") : S.Label("entity.dew_choose", "Choose");
    if (PackCard(session, scale, s32(45100) + s32(Packs.DewPackCount) * s32(30), S.Label("entity.dew_custom", "Custom"), "", s32(0), customPrice, "",
        customBounds, S.dew_choice === s32(S.DewPackCustom), customAtomic >= funding.minimum && customAtomic > s64(0))) { S.ChooseDewPack(s32(S.DewPackCustom)); }
    EditField(session, scale, s32(6), S.Label("entity.dew_amount", "Dew amount"),
        {x: customBounds.x + float32(10) * scale, y: customBounds.y + float32(72) * scale, width: customBounds.width - float32(20) * scale, height: float32(44) * scale}, s32(7));
    if (S.FieldOf(s32(6)).focused) { S.ChooseDewPack(s32(S.DewPackCustom)); }
    y += GridHeight(scale, s32(Packs.DewPackCount) + s32(1), width) + float32(10) * scale;
    const choice = S.dew_choice;
    const chosen = choice === s32(S.DewPackCustom) ? custom
        : choice >= s32(0) && choice < s32(Packs.DewPackCount) ? nativeSlice(Packs.DewPackSizes)[choice] : s64(0);
    const atomic = frame.funded && chosen > s64(0) ? Packs.DewPackAtomic(chosen, funding.atomic, funding.units) : s64(-1);
    if (!frame.funded) {
        const failed = S.dew_address_asked && !frame.busy && frame.error;
        Paragraph(session, scale, u64(45070), failed ? S.Label("entity.dew_rate_retry", "Could not load the Monero rate. Refresh to try again.")
            : S.Label("entity.dew_loading_rate", "Loading the Monero rate…"), x, y, width, float32(48));
        y += float32(56) * scale;
    } else if (atomic <= s64(0) || atomic < funding.minimum) {
        Paragraph(session, scale, u64(45071), chosen > s64(0) ? S.DewMinimumLabel(funding.minimum)
            : S.Label("entity.dew_type_amount", "Type how much Dew you want."), x, y, width, float32(48));
        y += float32(56) * scale;
    } else { y = Payment(session, scale, frame, chosen, atomic, x, y, width); }
    return y;
}

function Storage(session: Session, scale: float32, frame: S.DewShopFrame, x: float32, y: float32, width: float32): float32 {
    if (frame.pending) {
        Paragraph(session, scale, u64(45011), S.Label("entity.dew_pending", "A purchase is awaiting confirmation. Retry checks the same purchase."), x, y, width, float32(60));
        y += float32(68) * scale;
        if (!frame.busy && Action(session, s32(45012), S.Label("entity.retry", "Retry"), {x: x, y: y, width: width, height: float32(44) * scale})) { S.DewCommand("retry", frame.sequence); }
        return y + float32(56) * scale;
    }
    if (!frame.known || !frame.account.enabled || frame.busy) { return y; }
    TextLine(session, scale, u64(45013), S.Label("entity.storage_plans", "Storage plans"), x, y, width, s32(20));
    y += float32(40) * scale;
    for (let index = s32(0); index < s32(4); index += s32(1)) {
        const slot = index / s32(2);
        const yearly = index % s32(2) === s32(1);
        const cost = yearly ? frame.account.plans[slot].yearly_units : frame.account.plans[slot].monthly_units;
        if (cost <= s64(0) || cost > frame.account.balance) { continue; }
        if (Action(session, s32(45020) + index, S.DewStoragePlanLabel(slot, yearly, cost), {x: x, y: y, width: width, height: float32(44) * scale})) {
            nativeSet(nativeRef(S.dew_confirmation), index);
        }
        y += float32(56) * scale;
        if (S.dew_confirmation === index) {
            if (Action(session, s32(45030) + index, S.Label("entity.confirm_purchase", "Confirm purchase"),
                {x: x, y: y, width: width, height: float32(44) * scale}, true)) { S.DewBuyStoragePlan(frame.sequence, slot, yearly); }
            y += float32(56) * scale;
        }
    }
    return y;
}

function ShopBody(session: Session, scale: float32, frame: S.DewShopFrame, view: NativeScroll.ScrollResult): void {
    nativeSet(nativeRef(S.management_scroll), view.scroll_offset);
    let y = view.content.y + float32(16) * scale;
    let width = view.content.width - float32(32) * scale;
    if (width > float32(600) * scale) { width = float32(600) * scale; }
    const x = view.content.x + (view.content.width - width) * float32(0.5);
    if (!nativeRef(S.state).host_navigation) {
        if (Action(session, s32(45002), S.Label("entity.back", "Back"), {x: x, y: y, width: float32(76) * scale, height: float32(44) * scale})) {
            nativeSet(nativeRef(S.dew_page), false);
            nativeSet(nativeRef(S.dew_confirmation), s32(-1));
        }
        y += float32(56) * scale;
        TextLine(session, scale, u64(45003), "Dew", x, y, width, s32(28));
        y += float32(48) * scale;
    }
    if (App.AppSupports(REFERRAL_SERVICE)) {
        const row = WideButton(session, scale, s32(78030), S.Label("referral.title", "My referrals"), x, y, width);
        y = row.y;
        if (row.pressed) { S.OpenProfileReferrals(); }
    }
    if (!frame.available) {
        Paragraph(session, scale, u64(45004), S.Label("entity.dew_connect", "Sign in to use Dew"), x, y, width, float32(70));
        nativeSet(nativeRef(S.dew_height), y - view.content.y + float32(100) * scale);
        return;
    }
    const refreshWidth = float32(112) * scale;
    const pillWidth = width - refreshWidth - float32(12) * scale;
    <Box session={session} props={{key: u64(45060), bounds: {x: x, y: y, width: pillWidth, height: float32(52) * scale},
        fill: ThemeOr("surface", u32(0x1c3330ff), u32(0xffffffff)), border: ThemeOr("border", u32(0x34514aff), u32(0xc9d6d1ff)), radius: float32(26) * scale}}/>;
    <Box session={session} props={{key: u64(45061), bounds: {x: x + float32(8) * scale, y: y + float32(8) * scale, width: float32(36) * scale, height: float32(36) * scale},
        fill: ThemeOr("accent", u32(0x49a68eff), u32(0x298a71ff)), radius: float32(18) * scale}}/>;
    <SvgIcon session={session} props={{shape: S.DEW_DROP, color: ColorFromPacked(u32(0xffffffff)),
        bounds: {x: x + float32(16) * scale, y: y + float32(15) * scale, width: float32(20) * scale, height: float32(22) * scale}}}/>;
    const balance = frame.known ? S.DewDecimal(frame.account.balance, s64(Dew.DewUnits), "Dew") : frame.busy ? S.Label("entity.working", "Working…") : "… Dew";
    TextLine(session, scale, u64(45006), balance, x + float32(54) * scale, y + float32(8) * scale, pillWidth - float32(62) * scale, s32(22));
    if (!frame.busy && <Button session={session} props={{key: u64(45007), id: s32(45007), label: S.Label("entity.refresh", "Refresh"),
        bounds: {x: x + width - refreshWidth, y: y + float32(4) * scale, width: refreshWidth, height: float32(44) * scale},
        tone: ButtonTone.ButtonToneNeutral, emphasis: ButtonEmphasis.ButtonEmphasisSoft}}/>) { S.DewShopRefresh(frame.sequence); }
    y += float32(68) * scale;
    if (frame.play_edition || frame.funding_allowed) {
        TextLine(session, scale, u64(45050), S.Label("entity.dew_buy", "Buy Dew"), x, y, width, s32(22));
        y += float32(44) * scale;
    }
    if (frame.play_edition) { y = PlayPacks(session, scale, frame, x, y, width); }
    else if (frame.funding_allowed) { y = MoneroPacks(session, scale, frame, x, y, width); }
    App.AppKeyboard(S.FieldOf(s32(6)).focused);
    if (nativeRef(S.state).show_storage) { y = Storage(session, scale, frame, x, y, width); }
    if (frame.error) {
        Paragraph(session, scale, u64(45040), S.Label("entity.dew_error", "Could not confirm the node's response. Refresh or retry."), x, y, width, float32(64));
        y += float32(72) * scale;
    }
    nativeSet(nativeRef(S.dew_height), y - view.content.y + float32(32) * scale);
}

export function DewShop(session: Session, scale: float32): void {
    const frame = S.DewShopRead();
    const area = App.AppBounds();
    <Box session={session} props={{key: u64(45000), bounds: area, fill: ThemeOr("canvas", u32(0x142724ff), u32(0xeef4f2ff))}}/>;
    const content = S.dew_height > float32(0) ? S.dew_height : float32(1180) * scale;
    const scroll = <Scroll session={session} props={{key: u64(45001), bounds: area, content_height: s32(content), scroll_offset: S.management_scroll}}
        children={(view: NativeScroll.ScrollResult): void => { ShopBody(session, scale, frame, view); }}/>;
    if (!scroll.opened) { nativeSet(nativeRef(S.management_scroll), scroll.scroll_offset); }
}
