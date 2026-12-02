import { type ReactNode } from "react";
import { type Settings } from "../../domain/types";

/** One page's rows (mock 31): no card, each child a row with a hairline under it. */
export function Card({ children }: { children: ReactNode }) {
  return <div className="[&>*]:border-b [&>*]:border-bg [&>*]:py-[14px]">{children}</div>;
}

export const SubHead = ({ children }: { children: ReactNode }) => <h2 className="t-label mt-6 text-muted">{children}</h2>;

export type SetFn = <K extends keyof Settings>(key: K) => (value: Settings[K]) => void;
