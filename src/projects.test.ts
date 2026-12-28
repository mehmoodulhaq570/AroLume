import { expect, it } from "vitest";
import { workingProjects, type ProjectSummary } from "./projects";

it("finds the projects that closing the window would interrupt", () => {
  const s = (status: ProjectSummary["status"], pending = 0): ProjectSummary => ({ status, pending, pendingText: null, model: null, tokens: 0 });
  const projects = ["a", "b", "c", "d", "e"].map((id) => ({ id, folder: id }));
  const working = workingProjects(projects, { a: s("ready"), b: s("busy"), c: s("ready", 1), d: s("asleep") });
  expect(working.map((p) => p.id)).toEqual(["b", "c"]);
});
