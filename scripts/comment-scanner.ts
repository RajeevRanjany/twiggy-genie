import ts from "typescript";

export interface CommentHit {
  line: number;
  text: string;
}

type Scanner = (source: string) => number[];

const scriptExtensions: Record<string, ts.ScriptKind> = {
  ".ts": ts.ScriptKind.TS,
  ".mts": ts.ScriptKind.TS,
  ".cts": ts.ScriptKind.TS,
  ".tsx": ts.ScriptKind.TSX,
  ".js": ts.ScriptKind.JS,
  ".mjs": ts.ScriptKind.JS,
  ".cjs": ts.ScriptKind.JS,
  ".jsx": ts.ScriptKind.JSX,
  ".json": ts.ScriptKind.JSON,
};

const hashCommentFileNames = new Set([".gitignore", ".gitattributes", ".npmrc", ".nvmrc", ".dockerignore", "Dockerfile", ".env.example"]);
const hashCommentExtensions = new Set([".yml", ".yaml", ".toml", ".sh", ".env", ".properties"]);
const skippedExtensions = new Set([".csv", ".png", ".jpg", ".jpeg", ".gif", ".ico", ".svg", ".webp", ".woff", ".woff2", ".lock"]);
const skippedFileNames = new Set(["pnpm-lock.yaml"]);

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot <= 0 ? "" : fileName.slice(dot);
}

function baseNameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function scriptCommentPositions(kind: ts.ScriptKind): Scanner {
  return (source) => {
    const sourceFile = ts.createSourceFile("scan", source, ts.ScriptTarget.Latest, true, kind);
    const positions = new Set<number>();
    const record = (ranges: ts.CommentRange[] | undefined) => {
      for (const range of ranges ?? []) positions.add(range.pos);
    };
    const visit = (node: ts.Node) => {
      if (node.kind !== ts.SyntaxKind.JsxText) {
        record(ts.getLeadingCommentRanges(source, node.pos));
        record(ts.getTrailingCommentRanges(source, node.end));
      }
      for (const child of node.getChildren(sourceFile)) visit(child);
    };
    visit(sourceFile);
    if (source.startsWith("#!")) positions.add(0);
    return [...positions].filter((position) => !isInsideJsxText(sourceFile, position));
  };
}

function isInsideJsxText(sourceFile: ts.SourceFile, position: number): boolean {
  let insideJsxText = false;
  const visit = (node: ts.Node) => {
    if (position < node.getFullStart() || position >= node.end) return;
    if (node.kind === ts.SyntaxKind.JsxText) {
      insideJsxText = true;
      return;
    }
    for (const child of node.getChildren(sourceFile)) visit(child);
  };
  visit(sourceFile);
  return insideJsxText;
}

function delimitedCommentPositions(options: { lineMarkers: string[]; blockMarker: boolean; quotes: string[] }): Scanner {
  return (source) => {
    const positions: number[] = [];
    let index = 0;
    while (index < source.length) {
      const char = source[index] ?? "";
      if (options.quotes.includes(char)) {
        index = skipQuoted(source, index, char);
        continue;
      }
      if (options.blockMarker && source.startsWith("/*", index)) {
        positions.push(index);
        const close = source.indexOf("*/", index + 2);
        index = close === -1 ? source.length : close + 2;
        continue;
      }
      if (options.lineMarkers.some((marker) => source.startsWith(marker, index))) {
        positions.push(index);
        const newline = source.indexOf("\n", index);
        index = newline === -1 ? source.length : newline;
        continue;
      }
      index += 1;
    }
    return positions;
  };
}

function skipQuoted(source: string, start: number, quote: string): number {
  let index = start + 1;
  while (index < source.length) {
    const char = source[index];
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === quote) return index + 1;
    if (char === "\n" && quote !== "`") return index + 1;
    index += 1;
  }
  return index;
}

function hashCommentPositions(source: string): number[] {
  const positions: number[] = [];
  let offset = 0;
  for (const line of source.split("\n")) {
    const position = hashPositionInLine(line);
    if (position !== -1) positions.push(offset + position);
    offset += line.length + 1;
  }
  return positions;
}

function hashPositionInLine(line: string): number {
  let quote: string | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quote) {
      if (char === "\\" && quote === '"') index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === "#") {
      const previous = index === 0 ? " " : line[index - 1];
      if (previous === " " || previous === "\t") return index;
    }
  }
  return -1;
}

function htmlCommentPositions(source: string): number[] {
  const positions: number[] = [];
  let index = source.indexOf("<!--");
  while (index !== -1) {
    positions.push(index);
    index = source.indexOf("<!--", index + 4);
  }
  return positions;
}

export function scannerFor(path: string): Scanner | null {
  const fileName = baseNameOf(path);
  const extension = extensionOf(fileName);
  if (skippedFileNames.has(fileName) || skippedExtensions.has(extension)) return null;
  const scriptKind = scriptExtensions[extension];
  if (scriptKind !== undefined) return scriptCommentPositions(scriptKind);
  if (hashCommentFileNames.has(fileName) || hashCommentExtensions.has(extension) || fileName.startsWith(".env")) {
    return hashCommentPositions;
  }
  if (extension === ".css") return delimitedCommentPositions({ lineMarkers: [], blockMarker: true, quotes: ['"', "'"] });
  if (extension === ".sql") return delimitedCommentPositions({ lineMarkers: ["--"], blockMarker: true, quotes: ["'", '"'] });
  if (extension === ".md" || extension === ".mdx" || extension === ".html") return htmlCommentPositions;
  return null;
}

export function findComments(path: string, source: string): CommentHit[] | null {
  const scanner = scannerFor(path);
  if (!scanner) return null;
  return scanner(source)
    .sort((a, b) => a - b)
    .map((position) => ({
      line: source.slice(0, position).split("\n").length,
      text: (source.slice(position).split("\n")[0] ?? "").slice(0, 80),
    }));
}
