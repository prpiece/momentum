import { Row } from "./Row";
import { DataSection } from "./DataSection";
import { saveWorkspace } from "../../db/repo";
import { hydrate } from "../../stores/data";
import { hydrateFocus, saveSessions } from "../../stores/focus";
import { hydrateHabits, saveHabitData } from "../../stores/habits";
import { toast } from "../../stores/ui";

export function DataPage() {
  return (
      <div className="space-y-5 py-4">
        <DataSection />
        {import.meta.env.DEV && (
          <Row label="Developer sample data">
            <button
              type="button"
              onClick={async () => {
                const seed = await import("../../dev/seed");
                const ws = seed.sampleWorkspace();
                await saveWorkspace(ws);
                await saveHabitData(seed.sampleHabits());
                await saveSessions(seed.sampleFocus(ws.tasks));
                await Promise.all([hydrate(), hydrateHabits(), hydrateFocus()]);
                toast("Sample data loaded");
              }}
              className="btn btn-secondary"
            >
              Load sample data
            </button>
          </Row>
        )}
      </div>
  );
}
