import { describe, expect, it } from "vitest";
import { markUnsaved, unsavedFiles } from "./unsaved";

describe("unsaved files", () => {
  it("tracks files per folder and forgets saved ones", () => {
    markUnsaved("D:/a", "README.md", true);
    markUnsaved("D:/b", "README.md", true);
    markUnsaved("D:/a", "README.md", true);
    expect(unsavedFiles()).toEqual(["README.md", "README.md"]);
    markUnsaved("D:/a", "src/x.ts", true);
    expect(unsavedFiles("D:/a")).toEqual(["README.md", "src/x.ts"]);
    expect(unsavedFiles("D:/")).toEqual([]);
    markUnsaved("D:/a", "src/x.ts", false);
    markUnsaved("D:/a", "README.md", false);
    expect(unsavedFiles()).toEqual(["README.md"]);
    markUnsaved("D:/b", "README.md", false);
    expect(unsavedFiles()).toEqual([]);
  });
});
