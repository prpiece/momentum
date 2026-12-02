import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { webUrl } from "../../lib/links";
import { NoteMarkdown } from "./NoteMarkdown";

describe("note links", () => {
  it("refuses non-http(s) schemes", () => {
    expect(webUrl("javascript:alert(1)")).toBeNull();
    expect(webUrl("data:text/html,<b>x</b>")).toBeNull();
    expect(webUrl("https://example.com/")).toBe("https://example.com/");
  });
  it("does not render javascript:/data: hrefs", () => {
    const html = renderToStaticMarkup(createElement(NoteMarkdown, { children: "[a](javascript:alert(1)) [b](data:text/html,x) [c](https://ok.com)" }));
    expect(html).not.toMatch(/href="(javascript|data):/i);
    expect(html).toContain('href="https://ok.com"');
  });
});
