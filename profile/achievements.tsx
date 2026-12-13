import { signal, viewport, type Element, type Signal } from "ziran";
import { Tabs } from "ziran/mui/tabs";
import { Dialog, DialogBody } from "ziran/ui/dialog";
import { dateText } from "ziran/time/time";
import { createAwardLedger, type AwardLedger, type AwardSource } from "./award-ledger";
import { ProfileAction } from "./action";
import { profile } from "./state";
import { t } from "../locale";
import "./achievements.css";

export interface Achievement {
  id: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  awarded: boolean;
  earned_day: number;
  icon_source: string;
}

export interface AchievementApp {
  id: string;
  label: (locale: number) => string;
  read: (
    locale: number
  ) => { revision: string; achievements: Achievement[] } | undefined;
  source?: AwardSource;
  compact?: boolean;
  icon?: (source: string) => Element | undefined;
}

// Each host registers its own installed apps once. No view state or progress
// is shared between different ProfileScreen hosts in the same process.
export function createAchievements(
  title: (locale: number) => string
): AchievementRegistry {
  const apps: AchievementApp[] = [];
  const ledger = createAwardLedger();
  const selected = signal("");
  const rows = signal<Achievement[]>([]);
  const loading = signal(false);
  let revision = "",
    language = -1,
    nextRead = 0,
    owner = "",
    node = "";
  function register(app: AchievementApp) {
    if (app.id === "" || apps.some((entry) => entry.id === app.id)) {
      throw Error("Achievement app IDs must be unique");
    }
    if (app.source !== undefined) {
      ledger.register(app.source);
    }
    apps.push(app);
  }
  function close() {
    selected.value = "";
    rows.value = [];
    loading.value = false;
    revision = "";
    language = -1;
    nextRead = 0;
  }
  function select(id: string) {
    close();
    owner = profile.value.owner_id;
    node = profile.value.nodes[profile.value.preferred];
    selected.value = id;
    loading.value = true;
  }
  function current() {
    return (
      selected.value !== "" &&
      owner === profile.value.owner_id &&
      node === profile.value.nodes[profile.value.preferred]
    );
  }
  function frame(time: number, locale: number, active: boolean) {
    if (selected.value === "") {
      return false;
    }
    if (!active || !current()) {
      close();
      return true;
    }
    if (time < nextRead && (loading.value || language === locale)) {
      return false;
    }
    const app = apps.find((entry) => entry.id === selected.value);
    const result = app?.read(locale);
    nextRead = time + (result === undefined ? 150 : 1500);
    if (result === undefined) {
      return false;
    }
    if (language === locale && revision === result.revision) {
      return false;
    }
    language = locale;
    revision = result.revision;
    loading.value = false;
    rows.value = result.achievements;
    return true;
  }
  return {
    title,
    ledger,
    apps,
    register,
    select,
    selected,
    current,
    close,
    frame,
    rows,
    loading
  };
}

export interface AchievementRegistry {
  ledger: AwardLedger;
  title: (locale: number) => string;
  apps: AchievementApp[];
  register: (app: AchievementApp) => void;
  select: (id: string) => void;
  selected: Signal<string>;
  current: () => boolean;
  close: () => void;
  frame: (time: number, locale: number, active: boolean) => boolean;
  rows: Signal<Achievement[]>;
  loading: Signal<boolean>;
}

function Badge(props: { earned: boolean }) {
  return (
    <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden={true}>
      <path
        d={
          props.earned
            ? "M4 12L10 18L20 6"
            : "M8 3H16V7C16 13 8 13 8 7ZM8 5H4C4 10 7 11 10 11M16 5H20C20 10 17 11 14 11M12 12V18M8 20H16"
        }
        fill="none"
        stroke="currentColor"
        stroke-width={2}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

export function ProfileAchievements(props: {
  registry: AchievementRegistry;
  active: () => boolean;
  locale: () => number;
}) {
  const book = props.registry;
  const label = () => book.title(props.locale());
  const open = () => props.active() && book.current();
  const selected = () => book.apps.find((app) => app.id === book.selected.value);
  function badge(item: Achievement) {
    const app = selected();
    if (app !== undefined && app.icon !== undefined) {
      const icon = app.icon(item.icon_source);
      if (icon !== undefined) {
        return icon;
      }
    }
    return <Badge earned={item.awarded} />;
  }
  return (
    <div
      className="entity-awards"
      onFrame={(time) => book.frame(time, props.locale(), props.active())}
    >
      <ProfileAction
        id="entity-open-achievements"
        label={label}
        when={() => book.apps.length > 0}
        icon={<Badge earned={false} />}
        onActivate={() => book.select(book.apps[0].id)}
      />
      <Dialog
        id="entity-achievements"
        label={label}
        closeLabel={() => t(props.locale(), "close")}
        open={open}
        onCancel={book.close}
        width={() => Math.max(1, Math.min(580, viewport().width - 24))}
        scrollable={true}
      >
        <h2>{label()}</h2>
        <Tabs
          id="entity-achievement-tabs"
          label={label}
          items={() =>
            book.apps.map((app) => ({ id: app.id, label: app.label(props.locale()) }))
          }
          value={() => book.selected.value}
          onChange={book.select}
        />
        <DialogBody>
          <section
            key={book.selected.value}
            className={
              selected()?.compact
                ? "entity-achievement-list is-compact"
                : "entity-achievement-list"
            }
            role="tabpanel"
            aria-label={selected()?.label(props.locale()) ?? ""}
          >
            <p role="status" when={book.loading.value}>
              …
            </p>
            {book.rows.value.map((item) => (
              <article
                className={
                  item.awarded ? "entity-achievement is-earned" : "entity-achievement"
                }
                key={item.id}
              >
                <span className="entity-achievement-icon">{badge(item)}</span>
                <div className="entity-achievement-detail">
                  <div className="entity-achievement-heading">
                    <h3>{item.title}</h3>
                    <span className="entity-achievement-value">
                      {item.awarded && item.earned_day > 0
                        ? "✓ " + dateText(item.earned_day)
                        : (item.awarded ? "✓ " : "") +
                          String(item.awarded ? item.target : item.progress) +
                          "/" +
                          String(item.target)}
                    </span>
                  </div>
                  {selected()?.compact ? undefined : <p>{item.description}</p>}
                  <div className="entity-achievement-meter">
                    <div
                      style={
                        "width:" +
                        String(
                          Math.floor(
                            (item.awarded
                              ? 1
                              : Math.min(1, item.progress / item.target)) * 100
                          )
                        ) +
                        "%;"
                      }
                    />
                  </div>
                </div>
              </article>
            ))}
          </section>
        </DialogBody>
      </Dialog>
    </div>
  );
}
