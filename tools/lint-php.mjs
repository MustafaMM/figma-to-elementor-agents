import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import PhpParser from "php-parser";

const root = path.resolve(import.meta.dirname, "..", "wordpress", "figma-to-elementor-agent");
const parser = new PhpParser({ parser: { php7: true, suppressErrors: false }, ast: { withPositions: true } });

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const output = [];
  for (const entry of entries) {
    if (entry.name === "vendor") continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) output.push(...await files(fullPath));
    else if (entry.name.endsWith(".php")) output.push(fullPath);
  }
  return output;
}

const phpFiles = await files(root);
for (const file of phpFiles) {
  parser.parseCode(await readFile(file, "utf8"), file);
}
process.stdout.write(`Parsed ${phpFiles.length} PHP files.\n`);
