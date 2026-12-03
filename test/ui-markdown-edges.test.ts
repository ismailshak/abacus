import { describe, expect, test } from "bun:test";
import { renderMarkdown } from "../src/ui/lib/markdown.ts";

const known = new Set(["proj-1", "proj-1.2", "proj-1.2.3", "ab-12"]);
const md = (s: string) => renderMarkdown(s, { isBead: (id) => known.has(id) });
const hrefs = (html: string) => [...html.matchAll(/<a href="([^"]*)"/g)].map((m) => m[1]);
const refs = (html: string) => [...html.matchAll(/data-open="([^"]*)"/g)].map((m) => m[1]);

describe("emphasis edges", () => {
  test("emphasis nests inside bold", () => {
    expect(md("**bold *it* bold**")).toBe("<p><strong>bold <em>it</em> bold</strong></p>");
  });

  test("bold nests inside emphasis", () => {
    expect(md("*a **b** c*")).toBe("<p><em>a <strong>b</strong> c</em></p>");
    expect(md("*a **b***")).toBe("<p><em>a <strong>b</strong></em></p>");
  });

  test("three stars are bold and emphasis together", () => {
    expect(md("***x***")).toBe("<p><em><strong>x</strong></em></p>");
    expect(md("a ***b c*** d")).toBe("<p>a <em><strong>b c</strong></em> d</p>");
  });

  test("an unclosed opener stays literal", () => {
    expect(md("**unclosed")).toBe("<p>**unclosed</p>");
    expect(md("*unclosed")).toBe("<p>*unclosed</p>");
    expect(md("_unclosed")).toBe("<p>_unclosed</p>");
  });

  test("an opener or closer next to a space is not emphasis", () => {
    expect(md("a ** b ** c")).toBe("<p>a ** b ** c</p>");
    expect(md("** x**")).toBe("<p>** x**</p>");
    expect(md("a * b * c")).toBe("<p>a * b * c</p>");
  });

  test("an empty pair is not emphasis", () => {
    expect(md("**")).toBe("<p>**</p>");
    expect(md("a ** b")).not.toContain("<strong>");
  });

  test("underscores inside a word stay plain, at a word edge they emphasise", () => {
    expect(md("snake_case_name")).toBe("<p>snake_case_name</p>");
    expect(md("_a_b")).toBe("<p>_a_b</p>");
    expect(md("_a_")).toBe("<p><em>a</em></p>");
  });

  test("a stray star after a closed pair is left alone", () => {
    expect(md("*a*b*")).toBe("<p><em>a</em>b*</p>");
  });

  test("markup inside a code span is not interpreted", () => {
    expect(md("`**x**`")).toBe("<p><code>**x**</code></p>");
  });

  test("emphasis does not leak across paragraphs", () => {
    expect(md("**a\n\nb**")).toBe("<p>**a</p><p>b**</p>");
  });
});

describe("bare URL edges", () => {
  test("trailing sentence punctuation stays outside the link", () => {
    for (const p of [".", ",", ";", ":", "!", "?"]) {
      const html = md(`see https://x.com/a${p}`);
      expect(hrefs(html)).toEqual(["https://x.com/a"]);
      expect(html).toEndWith(`</a>${p}</p>`);
    }
  });

  test("several trailing marks are all stripped", () => {
    expect(hrefs(md("https://x.com/a?!"))).toEqual(["https://x.com/a"]);
    expect(hrefs(md("https://x.com/a),"))).toEqual(["https://x.com/a"]);
  });

  test("a wrapping parenthesis stays outside", () => {
    const html = md("(https://x.com/a)");
    expect(hrefs(html)).toEqual(["https://x.com/a"]);
    expect(html).toStartWith("<p>(<a");
  });

  test("punctuation inside the URL is kept and the ampersand is escaped", () => {
    const html = md("https://x.com/a?q=1&b=2!");
    expect(hrefs(html)).toEqual(["https://x.com/a?q=1&amp;b=2"]);
  });

  test("a URL glued to a word is not linked", () => {
    expect(hrefs(md("xhttps://x.com"))).toEqual([]);
  });

  test("a URL inside a markdown link is not linked a second time", () => {
    expect(hrefs(md("[https://x.com](https://x.com)"))).toEqual(["https://x.com"]);
  });

  test("a link followed by a period keeps the period outside", () => {
    expect(md("[l](https://x.com).")).toEndWith("</a>.</p>");
  });

  test("a non-web scheme is never linked", () => {
    expect(hrefs(md("javascript:alert(1)"))).toEqual([]);
    expect(hrefs(md("[x](javascript:alert(1))"))).toEqual([]);
    expect(hrefs(md("ftp://x.com"))).toEqual([]);
  });
});

describe("bead reference boundaries", () => {
  test("an existing id is a reference, an unknown one is text", () => {
    expect(refs(md("proj-1"))).toEqual(["proj-1"]);
    expect(refs(md("proj-99"))).toEqual([]);
  });

  test("punctuation, brackets and slashes are boundaries", () => {
    for (const s of ["proj-1.", "proj-1,", "(proj-1)", "proj-1!", "proj-1/x", "proj-1:"])
      expect(refs(md(s))).toEqual(["proj-1"]);
  });

  test("a dotted child id is taken whole, and its trailing period is not part of it", () => {
    expect(refs(md("proj-1.2"))).toEqual(["proj-1.2"]);
    expect(refs(md("proj-1.2."))).toEqual(["proj-1.2"]);
    expect(refs(md("proj-1.2.3"))).toEqual(["proj-1.2.3"]);
  });

  test("an id that only continues into a longer unknown id is text", () => {
    expect(refs(md("proj-1.2.3.4"))).toEqual([]);
    expect(refs(md("proj-1x"))).toEqual([]);
    expect(refs(md("proj-12"))).toEqual([]);
  });

  test("an id glued to a preceding word character is text", () => {
    expect(refs(md("xproj-1"))).toEqual([]);
    expect(refs(md("-proj-1"))).toEqual([]);
  });

  test("uppercase is not an id", () => {
    expect(refs(md("W-1"))).toEqual([]);
  });

  test("no references inside code or inside a link", () => {
    expect(refs(md("`proj-1`"))).toEqual([]);
    expect(refs(md("[proj-1](https://x.com)"))).toEqual([]);
  });

  test("a reference inside emphasis still works", () => {
    expect(refs(md("_proj-1_"))).toEqual(["proj-1"]);
  });

  test("without an isBead callback nothing becomes a reference", () => {
    expect(renderMarkdown("proj-1")).toBe("<p>proj-1</p>");
  });
});
