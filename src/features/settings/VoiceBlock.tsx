import { Row } from "./Row";
import { VoiceSection } from "./VoiceSection";
import { type Settings } from "../../domain/types";
import { ShortcutInput } from "./ShortcutInput";

/** Voice (D81) lives under General now: the model, the microphone and push to talk. */
export function VoiceBlock({ s, setShortcut }: { s: Settings; setShortcut: (which: "voiceShortcut", v: string) => void }) {
  return (
    <div className="space-y-3">
      <VoiceSection />
      <Row label="Push to talk">
        <ShortcutInput value={s.voiceShortcut} onChange={(v) => setShortcut("voiceShortcut", v)} />
      </Row>
      <p className="text-[length:var(--fs-sm)] text-muted">Hold the shortcut, say a task, let go, then press Enter. Or say “start focus”, “stop focus”, “open today”, “show matrix”, “show completed” or “open calendar”.</p>
    </div>
  );
}
