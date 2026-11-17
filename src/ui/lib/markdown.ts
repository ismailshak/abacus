/**
 * A small, safe markdown renderer for bead text (description, design,
 * acceptance criteria, notes). It returns an HTML string that is safe to
 * inject with {@html}: every character of the source is escaped, and the only
 * tags it ever emits are the ones written below. Raw HTML in the source is
 * shown as text; links must be http(s) or mailto.
 *
 * Blocks: paragraphs, headings, bullet and numbered lists, fenced code,
 * block quotes. Inline: `code`, **bold**, *italic*, _italic_, [text](url),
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
        out += `<code>${escapeHtml(src.slice(i + 1, end))}</code>`;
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

    if (c === "*" && src[i + 1] === "*") {
      const end = closer(src, "**", i + 2);
      if (end !== -1) {
        out += `<strong>${inline(src.slice(i + 2, end), ctx)}</strong>`;
        i = end + 2;
        continue;
      }
    }

    if (c === "*" || (c === "_" && !WORD.test(prev()))) {
      const end = closer(src, c, i + 1);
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
const HEADING = /^\s{0,3}#{1,6}\s+(.*)$/;
const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;

/** Render markdown to safe HTML. Empty input gives "". */
export function renderMarkdown(source: string, opts: MarkdownOptions = {}): string {
  const ctx: InlineContext = { ...opts, inLink: false };
  const out: string[] = [];
  let para: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  let quote: string[] = [];
  let code: string[] | null = null;

  const flushPara = () => {
    if (para.length > 0) out.push(`<p>${inline(para.join(" "), ctx)}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i, ctx)}</li>`).join("")}</${list.tag}>`);
    list = null;
  };
  const flushQuote = () => {
    if (quote.length > 0) out.push(`<blockquote><p>${inline(quote.join(" "), ctx)}</p></blockquote>`);
    quote = [];
  };
  const flushAll = () => {
    flushPara();
    flushList();
    flushQuote();
  };

  for (const line of source.replace(/\r\n?/g, "\n").split("\n")) {
    if (FENCE.test(line)) {
      if (code) {
        out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
        code = null;
      } else {
        flushAll();
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    if (line.trim() === "") {
      flushAll();
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = HEADING.exec(line))) {
      flushAll();
      out.push(`<h4>${inline((m[1] ?? "").trim(), ctx)}</h4>`);
    } else if ((m = BULLET.exec(line))) {
      flushPara();
      flushQuote();
      if (list?.tag !== "ul") {
        flushList();
        list = { tag: "ul", items: [] };
      }
      list.items.push(m[1] ?? "");
    } else if ((m = NUMBERED.exec(line))) {
      flushPara();
      flushQuote();
      if (list?.tag !== "ol") {
        flushList();
        list = { tag: "ol", items: [] };
      }
      list.items.push(m[1] ?? "");
    } else if (list && /^\s{2,}\S/.test(line)) {
      // A wrapped list item.
      list.items[list.items.length - 1] += " " + line.trim();
    } else if ((m = QUOTE.exec(line))) {
      flushPara();
      flushList();
      quote.push((m[1] ?? "").trim());
    } else {
      flushList();
      flushQuote();
      para.push(line.trim());
    }
  }
  if (code) out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
  flushAll();
  return out.join("");
}
