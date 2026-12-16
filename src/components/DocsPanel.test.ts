import { describe, expect, it } from "vitest";
import { type Doc, groupDocs } from "./DocsPanel";

const docs: Doc[] = [
  ["notes/b.md", 30],
  ["README.md", 10],
  ["design/plan.md", 20],
  ["notes/a.md", 5],
];

describe("groupDocs", () => {
  it("groups by folder, project root first, names sorted", () => {
    expect(groupDocs(docs, "", "folder")).toEqual([
      { label: "Project root", docs: [["README.md", 10]] },
      { label: "design", docs: [["design/plan.md", 20]] },
      { label: "notes", docs: [["notes/a.md", 5], ["notes/b.md", 30]] },
    ]);
  });
  it("lists newest first in recent mode", () => {
    expect(groupDocs(docs, "", "recent")[0].docs.map((d) => d[0])).toEqual(["notes/b.md", "design/plan.md", "README.md", "notes/a.md"]);
  });
  it("filters on any part of the path", () => {
    expect(groupDocs(docs, "NOTES", "recent")[0].docs.map((d) => d[0])).toEqual(["notes/b.md", "notes/a.md"]);
    expect(groupDocs(docs, "zzz", "folder")).toEqual([]);
  });
});
