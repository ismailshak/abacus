import { expect, test } from "bun:test";
import { commentPreview } from "../src/ui/lib/comment-preview.ts";

test("flattens markdown to one plain line", () => {
  expect(
    commentPreview("## Title\n\nSome **bold** and `code` with [a link](http://x.y).\n- item one\n- item two"),
  ).toBe("Title Some bold and code with a link. item one item two");
});

test("keeps snake_case words and drops code fences", () => {
  expect(commentPreview("```ts\nfoo_bar()\n```")).toBe("foo_bar()");
});
