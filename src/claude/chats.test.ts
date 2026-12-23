import { describe, expect, it } from "vitest";
import { chatsReducer, isWorking, type Chats } from "./useClaude";

describe("chats", () => {
  const start = chatsReducer(chatsReducer({}, { key: "p#0", a: { type: "starting", gen: 1 } }), { key: "p#0", a: { type: "user", text: "hi" } });
  const two: Chats = chatsReducer(start, { key: "p#1", a: { type: "starting", gen: 2 } });

  it("keeps a working chat while another one starts", () => {
    expect(isWorking(two["p#0"])).toBe(true);
    expect(isWorking(two["p#1"])).toBe(false);
  });

  it("gives each chat only its own events", () => {
    const done = chatsReducer(two, { key: "p#0", a: { type: "events", events: [{ gen: 1, data: { type: "result", subtype: "success" } }] } });
    expect(done["p#0"].status).toBe("ready");
    expect(done["p#1"]).toBe(two["p#1"]);
  });

  it("does not bring back a closed chat", () => {
    const closed = chatsReducer(two, { key: "p#0" });
    expect(chatsReducer(closed, { key: "p#0", a: { type: "exit", gen: 1 } })).toBe(closed);
  });
});
