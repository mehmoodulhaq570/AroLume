import { expect, it } from "vitest";
import { moveProject, workingProjects, type ProjectSummary } from "./projects";

const list = ["a", "b", "c"].map((id) => ({ id, folder: id }));
const order = (id: string, to: number) => moveProject(list, id, to).map((p) => p.id).join("");

it("moves a project up and down", () => {
  expect(order("c", 0)).toBe("cab");
  expect(order("a", 2)).toBe("bca");
  expect(order("b", 0)).toBe("bac");
});

it("keeps the list when the move is not possible", () => {
  expect(moveProject(list, "a", -1)).toBe(list);
  expect(moveProject(list, "c", 3)).toBe(list);
  expect(moveProject(list, "b", 1)).toBe(list);
  expect(moveProject(list, "gone", 0)).toBe(list);
});

it("finds the projects that closing the window would interrupt", () => {
  const s = (status: ProjectSummary["status"], pending = 0): ProjectSummary => ({ status, pending, pendingText: null, model: null, tokens: 0 });
  const projects = ["a", "b", "c", "d", "e"].map((id) => ({ id, folder: id }));
  const working = workingProjects(projects, { a: s("ready"), b: s("busy"), c: s("ready", 1), d: s("asleep") });
  expect(working.map((p) => p.id)).toEqual(["b", "c"]);
});
