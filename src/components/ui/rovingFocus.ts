/** Arrow Up/Down moves focus through `items`, wrapping. `from` is the current index (-1 starts at the end/first). */
export function rovingFocus(items: HTMLElement[], key: string, from = items.findIndex((x) => x === document.activeElement)) {
  items[(from + (key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
}
