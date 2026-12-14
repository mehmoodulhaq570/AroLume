import { describe, expect, it } from "vitest";
import { accountChip, accountName, currentAccount, type Account } from "./accounts";
import { closeText } from "./projects";

const def: Account = { id: "", dir: "C:\\Users\\u\\.claude", email: "me@home.com", plan: "Pro" };
const work: Account = { id: "C:\\Users\\u\\.claude-work", dir: "C:\\Users\\u\\.claude-work", email: "me@work.com", plan: "Max" };

describe("accounts", () => {
  it("names an account by its email, else its folder", () => {
    expect(accountName(work)).toBe("me");
    expect(accountName({ ...work, email: null })).toBe(".claude-work");
  });

  it("shows the plan on the chip when known", () => {
    expect(accountChip(work)).toBe("me · Max");
    expect(accountChip({ ...work, plan: null })).toBe("me");
  });

  it("falls back to the default when the saved folder is gone", () => {
    expect(currentAccount([def, work], work.id)).toBe(work);
    expect(currentAccount([def, work], "D:\\gone")).toBe(def);
    expect(currentAccount([], "")).toBeUndefined();
  });
});

describe("closeText", () => {
  const base = { status: "ready" as const, pending: 0, pendingText: null, model: null, tokens: 0 };
  it("warns when Claude is working or waiting", () => {
    expect(closeText({ ...base, status: "busy" })).toMatch(/still working/);
    expect(closeText({ ...base, pending: 1 })).toMatch(/waiting for your permission/);
    expect(closeText(base)).toMatch(/stops the Claude session/);
    expect(closeText(undefined)).toMatch(/\/resume/);
  });
});
