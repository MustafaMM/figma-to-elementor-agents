import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import archiver from "archiver";

const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, "wordpress", "figma-to-elementor-agent");
const outputDirectory = path.join(root, "dist");
const destination = path.join(outputDirectory, "figma-to-elementor-agent.zip");
await mkdir(outputDirectory, { recursive: true });

await new Promise((resolve, reject) => {
  const stream = createWriteStream(destination);
  const archive = archiver("zip", { zlib: { level: 9 } });
  stream.on("close", resolve);
  stream.on("error", reject);
  archive.on("error", reject);
  archive.pipe(stream);
  archive.glob("**/*", {
    cwd: source,
    ignore: ["tests/**", "vendor/**", "composer.*", "phpunit.xml.dist", "phpcs.xml.dist"]
  }, { prefix: "figma-to-elementor-agent" });
  void archive.finalize();
});

process.stdout.write(`${destination}\n`);
