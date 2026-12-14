import { describe, expect, it } from "vitest";
import { IMAGE_MAX_BYTES, imageProblem, splitDataUrl } from "./images";
import { MODES, nextMode } from "./Composer";

describe("images", () => {
  it("takes PNG, JPEG, GIF and WebP up to 5 MB", () => {
    expect(imageProblem({ type: "image/png", size: 1000, name: "a.png" })).toBeNull();
    expect(imageProblem({ type: "image/webp", size: IMAGE_MAX_BYTES, name: "a.webp" })).toBeNull();
    expect(imageProblem({ type: "image/bmp", size: 10, name: "a.bmp" })).toMatch(/not a PNG/);
    expect(imageProblem({ type: "text/plain", size: 10, name: "notes.txt" })).toMatch(/notes\.txt/);
    expect(imageProblem({ type: "image/jpeg", size: IMAGE_MAX_BYTES + 1, name: "big.jpg" })).toMatch(/larger than 5 MB/);
  });

  it("splits a data URL into media type and base64", () => {
    expect(splitDataUrl("data:image/png;base64,AAAA")).toEqual({ mediaType: "image/png", data: "AAAA" });
    expect(splitDataUrl("data:text/plain,hello")).toBeNull();
  });
});

describe("permission modes", () => {
  it("has Allow everything as the risky fourth mode", () => {
    expect(MODES.map((m) => m.value)).toEqual(["default", "acceptEdits", "plan", "bypassPermissions"]);
    expect(MODES.find((m) => m.value === "bypassPermissions")?.danger).toBe(true);
  });

  it("Shift+Tab goes through every mode and wraps", () => {
    expect(nextMode("default")).toBe("acceptEdits");
    expect(nextMode("plan")).toBe("bypassPermissions");
    expect(nextMode("bypassPermissions")).toBe("default");
  });
});
