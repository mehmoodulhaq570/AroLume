import { describe, expect, it } from "vitest";
import { exitText } from "./termText";

describe("exitText", () => {
  it("says a clean exit ended", () => {
    expect(exitText("PowerShell", 0)).toEqual({ text: "PowerShell ended.", crashed: false });
  });
  it("shows small codes as numbers and Windows crash codes in hex", () => {
    expect(exitText("Git Bash", 1).text).toBe("Git Bash stopped (exit code 1).");
    expect(exitText("PowerShell", 3221225786).text).toBe("PowerShell stopped (exit code 0xC000013A).");
  });
  it("handles an unknown code", () => {
    expect(exitText("PowerShell", null)).toEqual({ text: "PowerShell stopped.", crashed: true });
  });
});
