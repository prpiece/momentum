import { useState } from "react";
import type { HourRange } from "../../domain/autoPlan";
import { formatRanges, parseRanges } from "../../domain/workingHours";
import { Row } from "./Row";

/** One weekday's working hours as text, `09:00-12:00, 13:00-17:00`; blank is a day off. Saves when the field loses focus and the text reads. */
export function DayHours({ day, ranges, onChange }: { day: string; ranges: readonly HourRange[]; onChange: (r: HourRange[]) => void }) {
  const saved = formatRanges(ranges);
  const [text, setText] = useState(saved);
  const [prev, setPrev] = useState(saved);
  if (saved !== prev) (setPrev(saved), setText(saved));
  const bad = parseRanges(text) === null;
  return (
    <Row label={day}>
      <input
        className="input w-64 tabular-nums"
        aria-label={`${day} working hours`}
        aria-invalid={bad}
        placeholder="Day off"
        title="Hours as 09:00-12:00, 13:00-17:00. A range may cross midnight (22:00-02:00). Blank is a day off."
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const r = parseRanges(e.target.value);
          if (r) onChange(r);
        }}
        onBlur={() => bad && setText(saved)}
      />
    </Row>
  );
}
