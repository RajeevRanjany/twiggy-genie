import { describe, expect, it } from "vitest";
import { findComments } from "../../scripts/comment-scanner";

function lines(path: string, source: string): number[] {
  return (findComments(path, source) ?? []).map((hit) => hit.line);
}

describe("comment scanner for TypeScript", () => {
  it("flags line, block and doc comments", () => {
    const source = ["const a = 1; // trailing", "/* block */", "/** doc */", "export const b = a;"].join("\n");
    expect(lines("x.ts", source)).toEqual([1, 2, 3]);
  });

  it("ignores URLs and comment markers inside strings, templates and regexes", () => {
    const source = [
      'const url = "https://example.com/a";',
      "const tpl = `see http://x.y /* not */`;",
      "const re = /\\/\\//;",
      "export { url, tpl, re };",
    ].join("\n");
    expect(lines("x.ts", source)).toEqual([]);
  });

  it("flags directive comments", () => {
    expect(lines("x.ts", "// @ts-ignore\nexport const a: number = 1;")).toEqual([1]);
    expect(lines("x.ts", "/* eslint-disable */\nexport const a = 1;")).toEqual([1]);
  });

  it("flags JSX expression comments but not JSX text that looks like a comment", () => {
    const source = [
      "export function C() {",
      "  return (",
      "    <div>",
      "      {/* hidden */}",
      "      <a href=\"https://x.y\">http://x.y // not a comment</a>",
      "    </div>",
      "  );",
      "}",
    ].join("\n");
    expect(lines("c.tsx", source)).toEqual([4]);
  });

  it("flags a comment at the end of the file", () => {
    expect(lines("x.ts", "export const a = 1;\n// end")).toEqual([2]);
  });
});

describe("comment scanner for other formats", () => {
  it("flags hash comments in YAML but not hashes inside values", () => {
    const source = ["name: ci", "# comment", "url: http://x.y/#anchor", "key: 'a # b'", "other: value # trailing"].join("\n");
    expect(lines("ci.yml", source)).toEqual([2, 5]);
  });

  it("flags hash comments in gitignore and env example files", () => {
    expect(lines(".gitignore", "node_modules/\n# note\n")).toEqual([2]);
    expect(lines(".env.example", "A=1\n# note\nB=2")).toEqual([2]);
  });

  it("flags CSS block comments but not strings", () => {
    expect(lines("a.css", 'a { content: "/* x */"; }\n/* real */')).toEqual([2]);
  });

  it("flags SQL comments outside string literals", () => {
    expect(lines("m.sql", "SELECT '--not';\n-- real\n/* block */")).toEqual([2, 3]);
  });

  it("flags HTML comments in markdown", () => {
    expect(lines("README.md", "# Title\n\n<!-- hidden -->\n")).toEqual([3]);
  });

  it("skips data files", () => {
    expect(findComments("data/dishes.csv", "a,b")).toBeNull();
  });
});
