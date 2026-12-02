import { PanelLeftOpen, PanelRightOpen } from "lucide-react";
import { Tip } from "../../components/ui/Tip";
import { keyLabel } from "../../lib/platform";
import { useSettings } from "../../stores/settings";
import { iconBtn } from "./SidebarParts";

/** The title-bar button that brings back a hidden sidebar (D394). It sits at the sidebar's own edge of the strip. */
export function SidebarReveal() {
  const side = useSettings((s) => s.settings.sidebarSide);
  const update = useSettings((s) => s.update);
  const Icon = side === "left" ? PanelLeftOpen : PanelRightOpen;
  return (
    <Tip label={`Show sidebar (${keyLabel("[")})`} side="bottom">
      <button type="button" aria-label="Show sidebar" onClick={() => update({ sidebarCollapsed: false })} className={`${iconBtn} size-7 max-[719px]:hidden ${side === "left" ? "mr-auto" : ""}`}>
        <Icon size={15} strokeWidth={1.75} />
      </button>
    </Tip>
  );
}
