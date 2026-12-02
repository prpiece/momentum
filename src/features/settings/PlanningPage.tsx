import { AllDayChoices, AutoPlanSection } from "./AutoPlanSection";
import { LearnRows, StudyRows } from "./LearnStudySection";
import { type Settings } from "../../domain/types";
import { Card, SubHead } from "./SettingsCard";

export function PlanningPage({ s, update }: { s: Settings; update: (p: Partial<Settings>) => void }) {
  return (
      <>
        <Card>
          <AutoPlanSection s={s} update={update} />
        </Card>
        <SubHead>All-day events</SubHead>
        <Card>
          <AllDayChoices s={s} update={update} />
        </Card>
        <SubHead>Learned durations</SubHead>
        <Card>
          <LearnRows s={s} update={update} />
        </Card>
        <SubHead>Study</SubHead>
        <Card>
          <StudyRows s={s} update={update} />
        </Card>
      </>
  );
}
