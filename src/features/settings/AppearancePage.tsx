import { Switch } from "../../components/ui/Switch";
import { Segmented } from "../../components/ui/Segmented";
import { Row } from "./Row";
import { BackgroundSection } from "./BackgroundSection";
import { LayoutPicker } from "./LayoutPicker";
import { SCALE_MAX, SCALE_MIN, SCALE_STEP, type Settings } from "../../domain/types";
import { Card, type SetFn } from "./SettingsCard";
import { AccentPicker } from "./AccentPicker";

export function AppearancePage({ s, update, set }: { s: Settings; update: (p: Partial<Settings>) => void; set: SetFn }) {
  return (
      <Card>
        <Row label="Theme">
          <Segmented
            name="theme"
            label="Theme"
            value={s.theme}
            onChange={set("theme")}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
              { value: "system", label: "System" },
            ]}
          />
        </Row>
        <Row label="High contrast">
          <Segmented
            name="contrast"
            label="High contrast"
            value={s.contrast}
            onChange={set("contrast")}
            options={[
              { value: "system", label: "System" },
              { value: "normal", label: "Off" },
              { value: "high", label: "On" },
            ]}
          />
        </Row>
        <Row label="Accent">
          <AccentPicker value={s.accent} onChange={set("accent")} />
        </Row>
        <div className="space-y-3">
          <span className="block font-medium">Layout</span>
          <LayoutPicker />
        </div>
        {s.layout === "bar" && (
          <Row label="Floating bar">
            <Switch checked={s.barStyle === "floating"} onChange={(v) => update({ barStyle: v ? "floating" : "flat" })} label="Floating bar" />
          </Row>
        )}
        <BackgroundSection />
        {s.layout === "sidebar" && (
          <Row label="Sidebar position">
            <Segmented
              name="sidebarSide"
              label="Sidebar position"
              value={s.sidebarSide}
              onChange={set("sidebarSide")}
              options={[
                { value: "left", label: "Left" },
                { value: "right", label: "Right" },
              ]}
            />
          </Row>
        )}
        <Row label="Open tasks in">
          <Segmented
            name="taskOpen"
            label="Open tasks in"
            value={s.taskOpen}
            onChange={set("taskOpen")}
            options={[
              { value: "side", label: "Side panel" },
              { value: "center", label: "Centered window" },
            ]}
          />
        </Row>
        <Row label="Animations">
          <Segmented
            name="motion"
            label="Animations"
            value={s.motion}
            onChange={set("motion")}
            options={[
              { value: "system", label: "System" },
              { value: "on", label: "On" },
              { value: "off", label: "Off" },
            ]}
          />
        </Row>
        <Row label="Density">
          <Segmented
            name="density"
            label="Density"
            value={s.density}
            onChange={set("density")}
            options={[
              { value: "comfortable", label: "Comfortable" },
              { value: "compact", label: "Compact" },
            ]}
          />
        </Row>
        <Row label="Scale">
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={SCALE_MIN}
              max={SCALE_MAX}
              step={SCALE_STEP}
              value={s.scale}
              aria-label="Scale"
              aria-valuetext={`${Math.round(s.scale * 100)}%`}
              onChange={(e) => set("scale")(Number(e.target.value))}
              className="w-48 accent-[var(--accent)]"
            />
            <span className="w-10 text-right tabular-nums">{Math.round(s.scale * 100)}%</span>
          </div>
        </Row>
      </Card>
  );
}
