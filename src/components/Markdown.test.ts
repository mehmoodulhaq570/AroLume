import { marked } from "marked";
import { describe, expect, it } from "vitest";
import "./Markdown"; // sets up marked

const html = (s: string) => marked.parseInline(s, { async: false });

describe("bold", () => {
  it.each([
    ["3**,**000", "3<strong>,</strong>000"],
    ["stop**, plus** go", "stop<strong>, plus</strong> go"],
    ["**Note:**text", "<strong>Note:</strong>text"],
    ["**`x`**y", "<strong><code>x</code></strong>y"],
    ["**a *b* c.**d", "<strong>a <em>b</em> c.</strong>d"],
    ["**a** and **b**", "<strong>a</strong> and <strong>b</strong>"],
    ["***a***", "<em><strong>a</strong></em>"],
    ["**a *b***", "<strong>a <em>b</em></strong>"],
    ["**a **b** c**", "<strong>a <strong>b</strong> c</strong>"],
  ])("%s", (src, out) => expect(html(src)).toBe(out));

  it.each(["2 ** 3 ** 4", "f(**a) and g(**b)", "**still typing", "\\*\\*a:\\*\\*b"])("leaves %s alone", (src) =>
    expect(html(src)).not.toContain("<strong>"));

  it("leaves code alone", () => expect(html("`a**,**b`")).toBe("<code>a**,**b</code>"));
});
