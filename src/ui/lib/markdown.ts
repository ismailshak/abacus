/**
 * A small, safe markdown renderer for bead text (description, design,
 * acceptance criteria, notes). It returns an HTML string that is safe to
 * inject with {@html}: every character of the source is escaped, and the only
 * tags it ever emits are the ones written below. Raw HTML in the source is
 * shown as text; links must be http(s) or mailto.
 *
 * Blocks: paragraphs (a newline inside one becomes <br>), headings (the
 * shallowest level in the body is <h4>, the next deeper <h5>, anything deeper
 * <h6>), horizontal rules, bullet and numbered lists (nested by indentation,
 * mixed ul/ol, <ol start="N">, wrapped and loose items), GFM pipe tables
 * (<div class="table-wrap"><table>, align-center / align-right classes),
 * fenced code, block quotes. Inline: `code`, **bold**, *italic*, _italic_, [text](url),
 * bare URLs, and references to other beads (rendered as buttons carrying
 * data-open="<id>" when `isBead` says the id exists).
 */

export interface MarkdownOptions {
  /** True for ids of beads that exist; those become clickable references. */
  isBead?: (id: string) => boolean;
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

/** Only web and mail links are allowed; anything else (javascript:, data:, ...) is not a link. */
export function safeUrl(url: string): string | null {
  return /^(?:https?:\/\/|mailto:)[^\s<>"']+$/i.test(url) ? url : null;
}

const BEAD_REF = /^[a-z][a-z0-9]*-[a-z0-9]+(?:\.\d+)*/;
const BARE_URL = /^https?:\/\/[^\s<>"']+/i;
const WORD = /[A-Za-z0-9_-]/;

interface InlineContext extends MarkdownOptions {
  /** Inside a link: no nested links or bead references. */
  inLink: boolean;
}

function anchor(url: string, inner: string): string {
  return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
}

/** The index of the closing `marker` for an opener at `from`, requiring non-empty content that does not start or end with a space. */
function closer(src: string, marker: string, from: number): number {
  for (let j = src.indexOf(marker, from); j !== -1; j = src.indexOf(marker, j + 1)) {
    if (j === from) return -1;
    if (/\s/.test(src[from] ?? "") || /\s/.test(src[j - 1] ?? "")) continue;
    return j;
  }
  return -1;
}

/** The closing `*` for an emphasis opener at `from`, stepping over `**` pairs inside it, which are bold. */
function starCloser(src: string, from: number): number {
  for (let j = from; j < src.length; j++) {
    if (src[j] !== "*") continue;
    if (src[j + 1] === "*") {
      const end = closer(src, "**", j + 2);
      if (end !== -1) {
        j = end + 1;
        continue;
      }
    }
    if (j === from || /\s/.test(src[from] ?? "")) return -1;
    if (/\s/.test(src[j - 1] ?? "")) continue;
    return j;
  }
  return -1;
}

function inline(src: string, ctx: InlineContext): string {
  let out = "";
  let i = 0;
  const prev = () => src[i - 1] ?? "";
  while (i < src.length) {
    const c = src[i] as string;
    const rest = src.slice(i);

    if (c === "`") {
      const end = src.indexOf("`", i + 1);
      if (end > i + 1) {
        out += `<code>${escapeHtml(src.slice(i + 1, end).replace(/\n/g, " "))}</code>`;
        i = end + 1;
        continue;
      }
    }

    if (c === "[" && !ctx.inLink) {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(rest);
      const url = m?.[2] ? safeUrl(m[2]) : null;
      if (m && url) {
        out += anchor(url, inline(m[1] as string, { ...ctx, inLink: true }));
        i += m[0].length;
        continue;
      }
    }

    if (rest.startsWith("***")) {
      const end = closer(src, "***", i + 3);
      if (end !== -1) {
        out += `<em><strong>${inline(src.slice(i + 3, end), ctx)}</strong></em>`;
        i = end + 3;
        continue;
      }
    }

    if (c === "*" && src[i + 1] === "*") {
      const end = closer(src, "**", i + 2);
      if (end !== -1) {
        out += `<strong>${inline(src.slice(i + 2, end), ctx)}</strong>`;
        i = end + 2;
        continue;
      }
    }

    if (c === "*" || (c === "_" && !WORD.test(prev()))) {
      const end = c === "*" ? starCloser(src, i + 1) : closer(src, c, i + 1);
      // `_` only closes at a word edge, so snake_case stays plain.
      if (end !== -1 && (c === "*" || !WORD.test(src[end + 1] ?? ""))) {
        out += `<em>${inline(src.slice(i + 1, end), ctx)}</em>`;
        i = end + 1;
        continue;
      }
    }

    if (!ctx.inLink && (c === "h" || c === "H") && !WORD.test(prev())) {
      const m = BARE_URL.exec(rest);
      if (m) {
        const url = m[0].replace(/[.,;:!?)\]]+$/, "");
        if (safeUrl(url)) {
          out += anchor(url, escapeHtml(url));
          i += url.length;
          continue;
        }
      }
    }

    if (!ctx.inLink && ctx.isBead && /[a-z]/.test(c) && !WORD.test(prev())) {
      const id = BEAD_REF.exec(rest)?.[0];
      if (id && ctx.isBead(id)) {
        out += `<button type="button" class="bref" data-open="${escapeHtml(id)}">${escapeHtml(id)}</button>`;
        i += id.length;
        continue;
      }
    }

    out += escapeHtml(c);
    i++;
  }
  return out;
}

const FENCE = /^\s*```/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*)$/;
const RULE = /^\s{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const LIST_ITEM = /^([ \t]*)(?:([-*•])|(\d+)[.)])[ \t]+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** The width of a line's leading whitespace, a tab counting as four. */
function indentOf(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n++;
    else if (ch === "\t") n += 4;
    else break;
  }
  return n;
}

function listMarker(line: string): RegExpExecArray | null {
  return RULE.test(line) ? null : LIST_ITEM.exec(line);
}

/** Split a table row into raw cells. `\|` is a literal pipe, and pipes inside a code span do not split. */
function splitRow(row: string): string[] {
  const line = row.trim();
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i] as string;
    if (c === "\\" && line[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (c === "`") {
      const end = line.indexOf("`", i + 1);
      if (end > i + 1) {
        cur += line.slice(i, end + 1).replace(/\\\|/g, "|");
        i = end;
      } else {
        cur += c;
      }
    } else if (c === "|") {
      cells.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  cells.push(cur);
  if (line.startsWith("|")) cells.shift();
  if (cells.length > 1 && (cells[cells.length - 1] as string).trim() === "") cells.pop();
  return cells;
}

/** True when `lines[i]` is a table header row directly followed by a delimiter row with the same number of cells. */
function isTableStart(lines: string[], i: number): boolean {
  const head = lines[i];
  const delim = lines[i + 1];
  if (head === undefined || delim === undefined || !head.includes("|") || !delim.includes("|")) return false;
  if (!DELIMITER.test(delim)) return false;
  return splitRow(head).length === splitRow(delim).length;
}

interface ListItem {
  /** Paragraphs of the item; extra ones come from a blank line followed by an indented paragraph. */
  paras: string[];
  kids: ListNode[];
}
interface ListNode {
  tag: "ul" | "ol";
  start: number;
  items: ListItem[];
}
interface ListFrame {
  indent: number;
  list: ListNode;
  /** The array this list lives in: the root, or the kids of the item that owns it. */
  container: ListNode[];
}

function renderList(list: ListNode, ctx: InlineContext): string {
  const open = list.tag === "ol" && list.start !== 1 ? `<ol start="${list.start}">` : `<${list.tag}>`;
  const items = list.items.map((it) => {
    const text = it.paras.map((p) => inline(p, ctx).replace(/\n/g, "<br>")).join("<br><br>");
    return `<li>${text}${it.kids.map((k) => renderList(k, ctx)).join("")}</li>`;
  });
  return `${open}${items.join("")}</${list.tag}>`;
}

/** Parse the list that starts at `start`; returns its HTML and the index of the first line after it. */
function parseList(lines: string[], start: number, ctx: InlineContext): { html: string; next: number } {
  const roots: ListNode[] = [];
  const stack: ListFrame[] = [];
  let last: ListItem | null = null;
  let i = start;
  const append = (text: string) => {
    if (last) last.paras[last.paras.length - 1] += " " + text;
  };

  while (i < lines.length) {
    const line = lines[i] as string;
    if (line.trim() === "") {
      let k = i + 1;
      while (k < lines.length && (lines[k] as string).trim() === "") k++;
      const nxt = lines[k];
      if (nxt === undefined || FENCE.test(nxt)) break;
      if (listMarker(nxt)) {
        i = k;
        continue;
      }
      if (last && indentOf(nxt) >= 2) {
        last.paras.push(nxt.trim());
        i = k + 1;
        continue;
      }
      break;
    }

    const m = listMarker(line);
    if (m) {
      const tag = m[2] ? "ul" : "ol";
      const newList = (): ListNode => ({ tag, start: m[3] ? Number(m[3]) : 1, items: [] });
      let n = indentOf(m[1] ?? "");
      let top = stack[stack.length - 1];
      if (!top) {
        const list = newList();
        roots.push(list);
        top = { indent: n, list, container: roots };
        stack.push(top);
      } else {
        while (stack.length > 1 && n < (stack[stack.length - 1] as ListFrame).indent) stack.pop();
        top = stack[stack.length - 1] as ListFrame;
        if (n < top.indent) n = top.indent;
        if (n > top.indent) {
          const parent = top.list.items[top.list.items.length - 1] as ListItem;
          const list = newList();
          parent.kids.push(list);
          top = { indent: n, list, container: parent.kids };
          stack.push(top);
        } else if (top.list.tag !== tag) {
          const list = newList();
          top.container.push(list);
          stack.pop();
          top = { indent: top.indent, list, container: top.container };
          stack.push(top);
        }
      }
      last = { paras: [m[4] ?? ""], kids: [] };
      top.list.items.push(last);
      i++;
      continue;
    }

    if (FENCE.test(line)) break;
    if (indentOf(line) < 2 && (HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || isTableStart(lines, i)))
      break;
    append(line.trim());
    i++;
  }
  return { html: roots.map((r) => renderList(r, ctx)).join(""), next: i };
}

/** Render markdown to safe HTML. Empty input gives "". */
export function renderMarkdown(source: string, opts: MarkdownOptions = {}): string {
  const ctx: InlineContext = { ...opts, inLink: false };
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  const text = (s: string) => inline(s, ctx).replace(/\n/g, "<br>");

  // Heading levels are relative: the shallowest level used is h4, then h5, then h6.
  const levels = new Set<number>();
  let fenced = false;
  for (const line of lines) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced) {
      const h = HEADING.exec(line);
      if (h) levels.add((h[1] as string).length);
    }
  }
  const ranked = [...levels].sort((a, b) => a - b);
  const headingTag = (depth: number) => `h${Math.min(4 + ranked.indexOf(depth), 6)}`;

  let para: string[] = [];
  let quote: string[] = [];
  const flushPara = () => {
    if (para.length > 0) out.push(`<p>${text(para.join("\n"))}</p>`);
    para = [];
  };
  const flushQuote = () => {
    if (quote.length > 0) out.push(`<blockquote><p>${text(quote.join("\n"))}</p></blockquote>`);
    quote = [];
  };
  const flushAll = () => {
    flushPara();
    flushQuote();
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    let m: RegExpExecArray | null;

    if (FENCE.test(line)) {
      flushAll();
      const code: string[] = [];
      i++;
      while (i < lines.length && !FENCE.test(lines[i] as string)) code.push(lines[i++] as string);
      i++; // the closing fence, if there is one
      out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }
    if (line.trim() === "") {
      flushAll();
      i++;
    } else if ((m = HEADING.exec(line))) {
      flushAll();
      const tag = headingTag((m[1] as string).length);
      out.push(`<${tag}>${inline((m[2] ?? "").trim(), ctx)}</${tag}>`);
      i++;
    } else if (RULE.test(line)) {
      flushAll();
      out.push("<hr>");
      i++;
    } else if (isTableStart(lines, i)) {
      flushAll();
      const head = splitRow(line);
      const aligns = splitRow(lines[i + 1] as string).map((d) => {
        const c = d.trim();
        return c.startsWith(":") && c.endsWith(":")
          ? ' class="align-center"'
          : c.endsWith(":")
            ? ' class="align-right"'
            : "";
      });
      const cell = (tag: "th" | "td", cells: string[]) =>
        head.map((_, c) => `<${tag}${aligns[c] ?? ""}>${inline((cells[c] ?? "").trim(), ctx)}</${tag}>`).join("");
      const rows: string[] = [];
      i += 2;
      while (i < lines.length) {
        const row = lines[i] as string;
        if (row.trim() === "" || !row.includes("|") || FENCE.test(row)) break;
        rows.push(`<tr>${cell("td", splitRow(row))}</tr>`);
        i++;
      }
      out.push(
        `<div class="table-wrap"><table><thead><tr>${cell("th", head)}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`,
      );
    } else if (listMarker(line)) {
      flushAll();
      const r = parseList(lines, i, ctx);
      out.push(r.html);
      i = r.next;
    } else if ((m = QUOTE.exec(line))) {
      flushPara();
      quote.push((m[1] ?? "").trim());
      i++;
    } else {
      flushQuote();
      para.push(line.trim());
      i++;
    }
  }
  flushAll();
  return out.join("");
}
