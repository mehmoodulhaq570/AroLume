import { beforeEach, expect, it, vi } from "vitest";
import { loadNames, namesMatching, saveName } from "./chatNames";

let store: Record<string, string> = {};
beforeEach(() => {
  store = {};
  vi.stubGlobal("localStorage", { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v) });
});

it("saves a name on one line and removes it when empty", () => {
  expect(saveName("a", "  Login\n bug ")).toEqual({ a: "Login bug" });
  saveName("b", "Other");
  expect(loadNames()).toEqual({ a: "Login bug", b: "Other" });
  expect(saveName("a", "  ")).toEqual({ b: "Other" });
});

it("ignores broken storage", () => {
  store["ct.chatNames"] = "{broken";
  expect(loadNames()).toEqual({});
  store["ct.chatNames"] = '{"a":1,"b":"ok"}';
  expect(loadNames()).toEqual({ b: "ok" });
});

it("finds names without looking at case", () => {
  expect(namesMatching({ a: "Login bug", b: "Docs" }, " LOGIN ")).toEqual(["a"]);
  expect(namesMatching({ a: "Login bug" }, " ")).toEqual([]);
});
