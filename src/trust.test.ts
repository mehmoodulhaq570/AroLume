import { describe, expect, it } from "vitest";
import { isTrusted, trustFolder } from "./trust";

describe("trusted folders", () => {
  it("trusts only the folder that was confirmed", () => {
    expect(isTrusted("D:\\work\\app")).toBe(false);
    trustFolder("D:\\work\\app");
    expect(isTrusted("D:\\work\\app")).toBe(true);
    expect(isTrusted("D:\\work")).toBe(false);
    expect(isTrusted("D:\\work\\app\\sub")).toBe(false);
    expect(isTrusted("D:\\work\\app2")).toBe(false);
  });

  it("sees the same folder through slashes and letter case", () => {
    trustFolder("D:\\Work\\Lib");
    expect(isTrusted("d:/work/lib/")).toBe(true);
  });
});
