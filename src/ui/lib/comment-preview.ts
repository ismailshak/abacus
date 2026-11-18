/** A comment's markdown flattened to one plain line for a collapsed comment's preview (rough, not a parser). */
export function commentPreview(markdown: string): string {
  return markdown
    .replace(/```[^\n]*\n?/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/(\*\*|__|~~|`|\*|(?<![A-Za-z0-9])_|_(?![A-Za-z0-9]))/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
