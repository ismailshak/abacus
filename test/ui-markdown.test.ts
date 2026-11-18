import { describe, expect, test } from "bun:test";
import { escapeHtml, renderMarkdown, safeUrl } from "../src/ui/lib/markdown.ts";

const md = (s: string) => renderMarkdown(s);
const isBead = (id: string) => id === "w-abc" || id === "jx-1";

describe("tables", () => {
  test("basic", () => {
    expect(md("| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |")).toBe(
      '<div class="table-wrap"><table><thead><tr><th>a</th><th>b</th></tr></thead>' +
        "<tbody><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></tbody></table></div>",
    );
  });

  test("optional leading and trailing pipes", () => {
    expect(md("a | b\n--|--\n1 | 2")).toContain("<th>a</th><th>b</th>");
    expect(md("a | b\n--|--\n1 | 2")).toContain("<td>1</td><td>2</td>");
  });

  test("alignment", () => {
    const html = md("| l | c | r | n |\n|:--|:-:|--:|---|\n| 1 | 2 | 3 | 4 |");
    expect(html).toContain('<th>l</th><th class="align-center">c</th><th class="align-right">r</th><th>n</th>');
    expect(html).toContain('<td>1</td><td class="align-center">2</td><td class="align-right">3</td><td>4</td>');
  });

  test("escaped pipe and pipe in code stay in the cell", () => {
    const html = md("| a | b |\n|---|---|\n| x \\| y | `p|q` |");
    expect(html).toContain("<td>x | y</td><td><code>p|q</code></td>");
  });

  test("inline markup in cells", () => {
    const html = renderMarkdown("| a |\n|---|\n| **b** `c` [d](https://x.dev) w-abc |", { isBead });
    expect(html).toContain("<strong>b</strong>");
    expect(html).toContain("<code>c</code>");
    expect(html).toContain('<a href="https://x.dev"');
    expect(html).toContain('<button type="button" class="bref" data-open="w-abc">w-abc</button>');
  });

  test("ragged rows are padded or trimmed", () => {
    const html = md("| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |");
    expect(html).toContain("<tr><td>1</td><td></td></tr>");
    expect(html).toContain("<tr><td>1</td><td>2</td></tr>");
    expect(html).not.toContain("<td>3</td>");
  });

  test("ends at a blank line or a line without a pipe", () => {
    const html = md("| a |\n|---|\n| 1 |\n\nafter\n");
    expect(html).toContain("</table></div><p>after</p>");
    expect(md("| a |\n|---|\n| 1 |\nplain")).toContain("</table></div><p>plain</p>");
  });

  test("a pipe line without a delimiter row is a paragraph", () => {
    expect(md("| a | b |\n| 1 | 2 |")).toBe("<p>| a | b |<br>| 1 | 2 |</p>");
    expect(md("a | b\n---")).toBe("<p>a | b</p><hr>");
  });

  test("real shape: heading then a 5-column table", () => {
    const html = md(
      "### Per component\n\n| Component | Before | After | Delta | Notes |\n|---|---:|---:|---:|---|\n" +
        "| `foo-service` | ~59.5M (pr50, pr90) | 1.2M | -98% | `a|b` ok |",
    );
    expect(html.startsWith('<h4>Per component</h4><div class="table-wrap">')).toBe(true);
    expect(html).toContain("<td><code>foo-service</code></td>");
    expect(html).toContain('<td class="align-right">~59.5M (pr50, pr90)</td>');
    expect(html).toContain("<code>a|b</code> ok</td>");
    expect((html.match(/<th[ >]/g) ?? []).length).toBe(5);
  });
});

describe("headings", () => {
  test("shallowest present level is h4", () => {
    expect(md("## A\n\n### B")).toBe("<h4>A</h4><h5>B</h5>");
  });
  test("three levels give h4 h5 h6", () => {
    expect(md("# A\n## B\n### C")).toBe("<h4>A</h4><h5>B</h5><h6>C</h6>");
  });
  test("deeper levels clamp to h6, gaps are skipped", () => {
    expect(md("# A\n### B\n##### C\n###### D")).toBe("<h4>A</h4><h5>B</h5><h6>C</h6><h6>D</h6>");
  });
  test("headings in fenced code do not count", () => {
    expect(md("```\n# x\n```\n\n### real")).toContain("<h4>real</h4>");
  });
});

describe("hr", () => {
  test.each(["---", "***", "___", "- - -", "-----", "  ___  "])("%p", (line) => {
    expect(md(line)).toBe("<hr>");
  });
  test("directly under paragraph text is an hr, not a setext heading", () => {
    expect(md("Title\n---")).toBe("<p>Title</p><hr>");
  });
  test("does not break table delimiter rows", () => {
    expect(md("| a |\n|---|\n| 1 |")).not.toContain("<hr>");
  });
});

describe("soft breaks", () => {
  test("paragraph lines join with <br>", () => {
    expect(md("2026-11-13: Jira rewritten\nEvidence: live catalog")).toBe(
      "<p>2026-11-13: Jira rewritten<br>Evidence: live catalog</p>",
    );
  });
  test("blockquote lines join with <br>", () => {
    expect(md("> one\n> two")).toBe("<blockquote><p>one<br>two</p></blockquote>");
  });
  test("emphasis can span a soft break", () => {
    expect(md("**a\nb**")).toBe("<p><strong>a<br>b</strong></p>");
  });
  test("blank line separates paragraphs", () => {
    expect(md("a\n\nb")).toBe("<p>a</p><p>b</p>");
  });
});

describe("lists", () => {
  test("flat lists", () => {
    expect(md("- a\n* b\n• c")).toBe("<ul><li>a</li><li>b</li><li>c</li></ul>");
    expect(md("1. a\n2) b")).toBe("<ol><li>a</li><li>b</li></ol>");
  });
  test("ul in ul", () => {
    expect(md("- a\n  - b\n  - c\n- d")).toBe("<ul><li>a<ul><li>b</li><li>c</li></ul></li><li>d</li></ul>");
  });
  test("ol in ul, and back out", () => {
    expect(md("- a\n    1. x\n    2. y\n- b")).toBe("<ul><li>a<ol><li>x</li><li>y</li></ol></li><li>b</li></ul>");
  });
  test("three deep", () => {
    expect(md("- a\n  - b\n    - c\n- d")).toBe("<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li><li>d</li></ul>");
  });
  test("start number", () => {
    expect(md("3. a\n4. b")).toBe('<ol start="3"><li>a</li><li>b</li></ol>');
    expect(md("1. a")).toBe("<ol><li>a</li></ol>");
  });
  test("indented continuation joins with a space", () => {
    expect(md("- one\n  two\n- three")).toBe("<ul><li>one two</li><li>three</li></ul>");
  });
  test("lazy continuation joins with a space", () => {
    expect(md("- one\ntwo\n- three")).toBe("<ul><li>one two</li><li>three</li></ul>");
  });
  test("lazy continuation does not swallow blocks", () => {
    expect(md("- a\n## H")).toBe("<ul><li>a</li></ul><h4>H</h4>");
    expect(md("- a\n---")).toBe("<ul><li>a</li></ul><hr>");
    expect(md("- a\n> q")).toBe("<ul><li>a</li></ul><blockquote><p>q</p></blockquote>");
    expect(md("- a\n```\nx\n```")).toBe("<ul><li>a</li></ul><pre><code>x</code></pre>");
    expect(md("- a\n| h |\n|---|\n| 1 |")).toStartWith("<ul><li>a</li></ul><div");
  });
  test("loose item: blank line then indented paragraph continues the item", () => {
    expect(md("- a\n\n  more\n- b")).toBe("<ul><li>a<br><br>more</li><li>b</li></ul>");
  });
  test("blank line then unindented text ends the list", () => {
    expect(md("- a\n\nafter")).toBe("<ul><li>a</li></ul><p>after</p>");
  });
  test("blank line between items keeps one list", () => {
    expect(md("- a\n\n- b")).toBe("<ul><li>a</li><li>b</li></ul>");
  });
  test("switching list type at one level starts a new list", () => {
    expect(md("- a\n1. b")).toBe("<ul><li>a</li></ul><ol><li>b</li></ol>");
  });
  test("inline rendering inside items", () => {
    expect(renderMarkdown("- see w-abc and **x**", { isBead })).toBe(
      '<ul><li>see <button type="button" class="bref" data-open="w-abc">w-abc</button> and <strong>x</strong></li></ul>',
    );
  });
});

describe("code", () => {
  test("fenced code keeps its text and is escaped", () => {
    expect(md("```ts\nconst a = <b>;\n\n- not a list\n```")).toBe(
      "<pre><code>const a = &lt;b&gt;;\n\n- not a list</code></pre>",
    );
  });
  test("unclosed fence still renders", () => {
    expect(md("```\nx")).toBe("<pre><code>x</code></pre>");
  });
  test("inline code never contains a <br>", () => {
    expect(md("`a\nb`")).toBe("<p><code>a b</code></p>");
  });
});

describe("safety", () => {
  test("raw html is escaped", () => {
    const html = md("<script>alert(1)</script>\n\n- <img src=x onerror=1>\n\n| <b> |\n|---|\n| <i> |");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("<i>");
    expect(html).toContain("&lt;script&gt;");
  });
  test("javascript: links are not linked", () => {
    const html = md("[x](javascript:alert(1))\n\n| a |\n|---|\n| [y](javascript:alert(1)) |");
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("href");
  });
  test("attributes cannot be injected through table cells or bead refs", () => {
    const html = renderMarkdown('| a |\n|---|\n| [x](https://e.com" onclick="1) w-abc" onclick="1 |', {
      isBead: (id) => id.startsWith("w-abc"),
    });
    expect(html).not.toMatch(/<[^>]*\sonclick=/);
    const refs = [...html.matchAll(/data-open="([^"]*)"/g)].map((m) => m[1]);
    for (const r of refs) expect(r).toBe("w-abc");
  });
  test("alignment classes come only from the delimiter row", () => {
    const html = md('| a" class="x |\n|:-:|\n| b |');
    expect(html).not.toContain('class="x');
    expect(html).toContain('<th class="align-center">');
  });
  test("helpers", () => {
    expect(escapeHtml(`<&"'>`)).toBe("&lt;&amp;&quot;&#39;&gt;");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("https://a.dev/x")).toBe("https://a.dev/x");
    expect(safeUrl("mailto:a@b.c")).toBe("mailto:a@b.c");
  });
  test("empty input", () => {
    expect(md("")).toBe("");
  });
});
