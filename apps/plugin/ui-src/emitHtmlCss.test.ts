import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import type { FigoNode } from "../shared/ir";
import { emitHtmlCss, normalizeHtmlWhitespace } from "./emitHtmlCss";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string): FigoNode {
  const raw = readFileSync(join(__dirname, "__fixtures__", `${name}.json`), "utf8");
  return JSON.parse(raw) as FigoNode;
}

describe("emitHtmlCss golden fixtures", () => {
  const cases = [
    "vertical-stack",
    "horizontal-space-between-fill",
    "text-hug-vs-fill",
    "nested-al-in-group",
  ] as const;

  it.each(cases)("%s matches snapshot", (name) => {
    const ir = loadFixture(name);
    expect(normalizeHtmlWhitespace(emitHtmlCss(ir))).toMatchSnapshot();
  });
});
