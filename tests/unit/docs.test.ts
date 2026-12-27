import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ENDPOINTS } from "../../src/site/content/endpoints.ts";

it("the API guide in docs/ covers every call the site documents", () => {
  const guide = readFileSync("docs/API.md", "utf8");
  const missing = ENDPOINTS.flatMap((group) => group.list)
    .map((e) => `${e.method} ${e.path.split("?")[0]}`)
    .filter((call) => !guide.includes(call));
  expect(missing).toEqual([]);
});
