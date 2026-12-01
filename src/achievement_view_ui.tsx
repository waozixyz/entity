import * as NativeTabBar from "kryon/tab_bar";
import * as S from "achievement_view";
import * as App from "kryon/app_context";
import * as Theme from "profile_theme";
import { Session } from "kryon/session";
import { Rectangle } from "kryon/geometry";
import { Color } from "kryon/drawing_props";
import * as NativeText from "kryon/text";
import * as NativeScroll from "kryon/scroll";
import { Text } from "kryon/tsx/text";
import { Button } from "kryon/tsx/button";
import { SvgIcon } from "kryon/tsx/svg_icon";
import { Toggle } from "kryon/tsx/toggle";
import { TabBar } from "kryon/tsx/tab_bar";
import { Scroll } from "kryon/tsx/scroll";
import { TextUntilNul } from "std/text_buffer";

function Line(session: Session, key: u64, value: string, bounds: Rectangle, font: s32): void {
    <Text session={session} props={{key: key, text: value, bounds: bounds, size: font, wrap: NativeText.Wrap.TextWrapAuto}}/>;
}

// Rows of one earned group share the header; measurement matches rendering
// exactly, so the scroll height is the height the content actually takes.
function Rows(session: Session, scale: float32, area: Rectangle, width: float32, font: s32, titleFont: s32,
    labelWidth: float32, page: NativeRef<S.AchievementPage>, metrics: S.AchievementRowMetrics,
    x: float32, startY: float32): float32 {
    let y = startY;
    for (let index = s32(0); index < page.count; index += s32(1)) {
        const row = nativeAt(page.rows, index);
        const group = TextUntilNul(nativeSlice(row.group));
        const key = u64(51000) + u64(index) * u64(12);
        const fresh = index === s32(0) || TextUntilNul(nativeSlice(nativeAt(page.rows, index - s32(1)).group)) !== group;
        if (fresh) {
            y += float32(16) * scale;
            Line(session, key, group, {x: x, y: y, width: width, height: float32(36) * scale}, titleFont);
            y += float32(36) * scale;
        }
        const height = nativeAt(metrics.heights, index);
        if (y + height >= area.y && y <= area.y + area.height) {
            const color: Color = row.earned ? Theme.ThemeOr("accent", u32(0x7ab5a5ff), u32(0x347c6cff))
                : {r: u8(135), g: u8(143), b: u8(147), a: u8(255)};
            let shape = TextUntilNul(nativeSlice(row.icon));
            if (shape === "") { shape = "S2rr:M6 12L10 16L18 7"; }
            <SvgIcon session={session} props={{bounds: {x: x + float32(4) * scale, y: y + float32(8) * scale,
                width: float32(52) * scale, height: float32(52) * scale}, shape: shape, color: color}}/>;
            const labelX = x + float32(80) * scale;
            Line(session, key + u64(4), TextUntilNul(nativeSlice(row.title)),
                {x: labelX, y: y, width: labelWidth, height: nativeAt(metrics.titles, index)}, titleFont);
            const descriptionY = y + nativeAt(metrics.titles, index) + float32(8) * scale;
            Line(session, key + u64(5), TextUntilNul(nativeSlice(row.description)),
                {x: labelX, y: descriptionY, width: labelWidth, height: nativeAt(metrics.descriptions, index)}, font);
            const statusY = descriptionY + nativeAt(metrics.descriptions, index) + float32(8) * scale;
            Line(session, key + u64(6), App.AppLocale(row.earned ? "achievement_earned" : "achievement_locked"),
                {x: labelX, y: statusY, width: labelWidth, height: float32(24) * scale}, font);
            Line(session, key + u64(7), TextUntilNul(nativeSlice(row.progress)),
                {x: labelX, y: statusY + float32(24) * scale, width: labelWidth, height: float32(24) * scale}, font);
            if (row.earned && nativeAt(nativeSlice(row.date), s32(0)) !== u8(0)) {
                Line(session, key + u64(8), TextUntilNul(nativeSlice(row.date)),
                    {x: labelX, y: statusY + float32(48) * scale, width: labelWidth, height: float32(24) * scale}, font);
            }
        }
        y += height;
    }
    return y;
}

// Header, filters, rows and pager in the frame's order; every press writes
// through the checked native actions, so the scoped children stay pure.
function Body(session: Session, view: NativeScroll.ScrollResult, scale: float32, area: Rectangle, width: float32,
    font: s32, titleFont: s32, labelWidth: float32, showNavigation: boolean, page: NativeRef<S.AchievementPage>,
    metrics: S.AchievementRowMetrics, help: string, helpHeight: float32): void {
    const x = view.content.x + (view.content.width - width) * float32(0.5);
    let y = view.content.y + float32(16) * scale;
    if (showNavigation) {
        if (<Button session={session} props={{key: u64(50001), id: s32(50001),
            label: App.AppLocale("achievement_back"), bounds: {x: x, y: y, width: width, height: float32(44) * scale}}}/>) {
            nativeSet(nativeRef(S.achievement_open), false);
        }
        y += float32(56) * scale;
    }
    Line(session, u64(50002), App.AppLocale("achievements_title"),
        {x: x, y: y, width: width, height: float32(32) * scale}, s32(float32(24) * scale));
    y += float32(40) * scale;
    if (S.achievement_ready) {
        const summary = S.AchievementSummary();
        Line(session, u64(50003), summary,
            {x: x, y: y, width: width, height: float32(28) * scale}, font);
        S.AchievementRelease(summary);
    }
    y += float32(36) * scale;
    if (page.app_count > s32(0)) {
        const tabStorage: [NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab, NativeTabBar.Tab] = [{key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}, {key: u64(0), label: "", disabled: false, closeable: false},
            {key: u64(0), label: "", disabled: false, closeable: false}];
        const tabs: S.AchievementTabs = {tabs: tabStorage};
        nativeSet(tabs.tabs, s32(0), {key: u64(53000), label: App.AppLocale("achievement_all_apps"), disabled: false, closeable: false});
        let selected = s32(0);
        {
            const filter = S.AchievementFilter();
            for (let index = s32(0); index < page.app_count; index += s32(1)) {
                nativeSet(tabs.tabs, index + s32(1), {key: u64(53001) + u64(index), label: TextUntilNul(nativeSlice(nativeAt(page.apps, index).title)), disabled: false, closeable: false});
                if (TextUntilNul(nativeSlice(nativeAt(page.apps, index).id)) === filter) { selected = index + s32(1); }
            }
        }
        const bar = <TabBar session={session} props={{key: u64(53040), bounds: {x: x, y: y, width: width, height: float32(44) * scale},
            selected_index: selected, min_tab_width: s32(float32(88) * scale), max_tab_width: s32(float32(200) * scale),
            content_sized: true, focus_selected: true, scroll_offset: S.achievement_tab_scroll, scale: scale}}
            tabs={nativeSlice(tabs.tabs, s32(0), page.app_count + s32(1))}/>;
        nativeSet(nativeRef(S.achievement_tab_scroll), bar.scroll_offset);
        if (bar.selected_index >= s32(0) && bar.selected_index <= page.app_count && bar.selected_index !== selected) {
            if (bar.selected_index === s32(0)) { S.AchievementFilterReset(); }
            else { S.AchievementFilterApp(bar.selected_index - s32(1)); }
            nativeSet(nativeRef(S.achievement_requested), s32(0));
            nativeSet(nativeRef(S.achievement_scroll), s32(0));
            nativeSet(nativeRef(S.achievement_ready), false);
        }
        y += float32(60) * scale;
    }
    const toggleLabel = App.AppLocale("achievement_alerts_label");
    Line(session, u64(50004), toggleLabel,
        {x: x, y: y + float32(8) * scale, width: labelWidth, height: float32(36) * scale}, font);
    const toggle = <Toggle session={session} props={{key: u64(50005), id: s32(50005),
        bounds: {x: x + width - float32(56) * scale, y: y, width: float32(56) * scale, height: float32(44) * scale},
        label: toggleLabel, value: page.alerts, disabled: !S.achievement_ready}}/>;
    if (toggle.changed) { S.AchievementSetAlerts(toggle.value); }
    y += float32(52) * scale;
    Line(session, u64(50006), help, {x: x, y: y, width: width, height: helpHeight}, font);
    y += helpHeight + float32(16) * scale;
    if (S.achievement_error) {
        const problem = App.AppLocale("achievement_save_error");
        const problemHeight = S.AchievementWrappedHeight(problem, width, font, scale);
        Line(session, u64(50007), problem, {x: x, y: y, width: width, height: problemHeight}, font);
        y += problemHeight + float32(12) * scale;
    }
    y = Rows(session, scale, area, width, font, titleFont, labelWidth, page, metrics, x, y);
    const half = (width - float32(12) * scale) * float32(0.5);
    if (page.pages > s32(1)) {
        for (let direction = s32(0); direction < s32(2); direction += s32(1)) {
            const disabled = direction === s32(0) ? page.page === s32(0) : page.page + s32(1) >= page.pages;
            if (<Button session={session} props={{key: u64(52000) + u64(direction), id: s32(52000) + direction,
                bounds: {x: x + float32(direction) * (half + float32(12) * scale), y: y, width: half, height: float32(44) * scale},
                label: App.AppLocale(direction === s32(0) ? "achievement_previous" : "achievement_next"), disabled: disabled}}/>) {
                nativeSet(nativeRef(S.achievement_requested), page.page + (direction === s32(0) ? s32(-1) : s32(1)));
                nativeSet(nativeRef(S.achievement_ready), false);
                nativeSet(nativeRef(S.achievement_scroll), s32(0));
            }
        }
    }
}

export function Achievements(showNavigation: boolean): boolean {
    if (!S.AchievementPrepareFrame()) { return false; }
    const session = App.AppSession();
    let scale = App.AppScale();
    if (scale <= float32(0)) { scale = float32(1); }
    const page = nativeRef(S.achievement_page);
    const area = App.AppBounds();
    let width = area.width - float32(32) * scale;
    if (width > float32(720) * scale) { width = float32(720) * scale; }
    if (width < float32(120) * scale) { return true; }
    const font = s32(float32(14) * scale);
    const titleFont = s32(float32(18) * scale);
    const labelWidth = width - float32(80) * scale;
    const help = App.AppLocale("achievement_alerts_help");
    const helpHeight = S.AchievementWrappedHeight(help, width, font, scale);
    const metricZeros: [float32, float32, float32, float32, float32, float32, float32, float32, float32, float32, float32, float32, float32, float32, float32, float32, float32, float32, float32, float32] = [float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0), float32(0)];
    const metrics: S.AchievementRowMetrics = {heights: metricZeros, titles: metricZeros, descriptions: metricZeros};
    let height = (showNavigation ? float32(240) : float32(184)) * scale + helpHeight;
    if (page.app_count > s32(0)) { height += float32(60) * scale; }
    for (let index = s32(0); index < page.count; index += s32(1)) {
        const row = nativeAt(page.rows, index);
        const group = TextUntilNul(nativeSlice(row.group));
        const fresh = index === s32(0) || TextUntilNul(nativeSlice(nativeAt(page.rows, index - s32(1)).group)) !== group;
        if (fresh) { height += float32(52) * scale; }
        nativeSet(metrics.titles, index, S.AchievementWrappedHeight(TextUntilNul(nativeSlice(row.title)), labelWidth, titleFont, scale));
        nativeSet(metrics.descriptions, index, S.AchievementWrappedHeight(TextUntilNul(nativeSlice(row.description)), labelWidth, font, scale));
        nativeSet(metrics.heights, index, nativeAt(metrics.titles, index) + nativeAt(metrics.descriptions, index) + float32(92) * scale);
        height += nativeAt(metrics.heights, index);
    }
    const scroll = <Scroll session={session} props={{key: u64(50000), bounds: area,
        content_height: s32(height), scroll_offset: S.achievement_scroll, scale: scale}}
        children={(view: NativeScroll.ScrollResult): void => {
            Body(session, view, scale, area, width, font, titleFont, labelWidth, showNavigation, page, metrics, help, helpHeight);
        }}/>;
    nativeSet(nativeRef(S.achievement_scroll), scroll.scroll_offset);
    App.AppKeyboard(false);
    return true;
}
