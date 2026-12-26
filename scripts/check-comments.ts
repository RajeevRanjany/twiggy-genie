import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { findComments } from "./comment-scanner";

function listRepositoryFiles(): string[] {
  const output = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { encoding: "utf8" });
  return output.split("\0").filter((path) => path.length > 0 && existsSync(path));
}

function main(): void {
  const files = listRepositoryFiles();
  const unscanned: string[] = [];
  let violations = 0;
  for (const path of files) {
    const hits = findComments(path, readFileSync(path, "utf8"));
    if (hits === null) {
      unscanned.push(path);
      continue;
    }
    for (const hit of hits) {
      violations += 1;
      console.error(`${path}:${hit.line}  ${hit.text}`);
    }
  }
  console.log(`check:comments scanned ${files.length - unscanned.length} files, skipped ${unscanned.length} non-text or data files`);
  if (violations > 0) {
    console.error(`check:comments found ${violations} comment(s)`);
    process.exit(1);
  }
  console.log("check:comments passed");
}

main();
