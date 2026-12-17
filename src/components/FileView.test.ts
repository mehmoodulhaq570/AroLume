import { describe, expect, it } from "vitest";
import { isMarkdown, parseDiff, resolveLink, withEndings } from "./FileView";

describe("withEndings", () => {
  it("keeps LF files as they are", () => {
    expect(withEndings("a\nb\n", "x\ny\n")).toBe("a\nb\n");
  });
  it("puts CRLF back for CRLF files", () => {
    expect(withEndings("a\nb\n", "x\r\ny\r\n")).toBe("a\r\nb\r\n");
  });
});

describe("parseDiff", () => {
  const diff = [
    "diff --git a/README.md b/README.md",
    "index 1111111..2222222 100644",
    "--- a/README.md",
    "+++ b/README.md",
    "@@ -14,3 +14,4 @@ console.log(1)",
    " ",
    "-- item b",
    "+- item b (edited)",
    "+new",
    "\\ No newline at end of file",
    "",
  ].join("\n");

  it("drops the header and numbers old and new lines", () => {
    const rows = parseDiff(diff);
    expect(rows).toEqual([
      { kind: "hunk", text: "@@ -14 +14 @@ console.log(1)" },
      { kind: "ctx", text: "", old: 14, now: 14 },
      { kind: "del", text: "- item b", old: 15 },
      { kind: "add", text: "- item b (edited)", now: 15 },
      { kind: "add", text: "new", now: 16 },
    ]);
  });

  it("does not mistake the ---/+++ file header for changes", () => {
    expect(parseDiff("--- a/x\n+++ b/x\n")).toEqual([]);
  });

  it("returns nothing for empty output", () => {
    expect(parseDiff("")).toEqual([]);
  });
});

describe("resolveLink", () => {
  it("resolves against the folder of the open file", () => {
    expect(resolveLink("docs/guide.md", "api.md")).toBe("docs/api.md");
    expect(resolveLink("docs/guide.md", "./img/a.png")).toBe("docs/img/a.png");
    expect(resolveLink("docs/guide.md", "../README.md")).toBe("README.md");
  });

  it("treats a leading slash as the project root", () => {
    expect(resolveLink("docs/guide.md", "/src/main.ts")).toBe("src/main.ts");
  });

  it("drops #anchors and ?queries and decodes spaces", () => {
    expect(resolveLink("a.md", "b%20c.md#part?x=1")).toBe("b c.md");
  });

  it("refuses links that leave the project", () => {
    expect(resolveLink("a.md", "../outside.md")).toBeNull();
    expect(resolveLink("docs/a.md", "../../x.md")).toBeNull();
  });

  it("returns null for a bare anchor", () => {
    expect(resolveLink("a.md", "#top")).toBeNull();
  });
});

describe("isMarkdown", () => {
  it("knows markdown extensions, in any case", () => {
    expect(isMarkdown("README.md")).toBe(true);
    expect(isMarkdown("doc.MDX")).toBe(true);
    expect(isMarkdown("a.markdown")).toBe(true);
    expect(isMarkdown("main.ts")).toBe(false);
    expect(isMarkdown("md")).toBe(false);
  });
});
