import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const runtimeRoots = ["apps/cli/src", "apps/cli/dist", "packages/core/src", "packages/core/dist"];
const forbidden = [/\bopenai\b/i, /OPENAI_API_KEY/, /api\.openai\.com/i, /responses\.create\s*\(/];
const violations = [];

for (const root of runtimeRoots) {
  for (const file of await filesUnder(root)) {
    const content = await readFile(file, "utf8");
    for (const pattern of forbidden) {
      if (pattern.test(content)) violations.push(`${file}: ${pattern}`);
    }
  }
}

const corePackage = JSON.parse(await readFile("packages/core/package.json", "utf8"));
if (corePackage.dependencies?.openai || corePackage.devDependencies?.openai) {
  violations.push("packages/core/package.json: OpenAI SDK dependency");
}

const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
if (lock.packages?.["node_modules/openai"]) {
  violations.push("package-lock.json: OpenAI SDK remains installed");
}

if (violations.length) {
  process.stderr.write(`Paid AI API guard failed:\n${violations.map((item) => `- ${item}`).join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("Paid AI API guard passed: runtime has no OpenAI SDK, key, endpoint, or request call.\n");
}

async function filesUnder(root) {
  const output = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) output.push(...await filesUnder(fullPath));
    else if (/\.(ts|js|json)$/.test(entry.name)) output.push(fullPath);
  }
  return output;
}
