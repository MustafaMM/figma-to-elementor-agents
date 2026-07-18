import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { redactSecrets } from "./security/redact.js";

export class RunStore {
  readonly runId: string;
  readonly directory: string;

  private constructor(runId: string, directory: string) {
    this.runId = runId;
    this.directory = directory;
  }

  static async create(rootDirectory: string, runId = randomUUID()): Promise<RunStore> {
    const directory = path.resolve(rootDirectory, runId);
    await mkdir(directory, { recursive: true });
    return new RunStore(runId, directory);
  }

  static async open(rootDirectory: string, runId: string): Promise<RunStore> {
    const directory = path.resolve(rootDirectory, runId);
    await mkdir(directory, { recursive: true });
    return new RunStore(runId, directory);
  }

  path(...segments: string[]): string {
    return path.join(this.directory, ...segments);
  }

  async writeJson(name: string, value: unknown): Promise<string> {
    const destination = this.path(name);
    await mkdir(path.dirname(destination), { recursive: true });
    const temporary = `${destination}.${randomUUID()}.tmp`;
    await writeFile(temporary, `${JSON.stringify(redactSecrets(value), null, 2)}\n`, "utf8");
    await rename(temporary, destination);
    return destination;
  }

  async writeText(name: string, value: string): Promise<string> {
    const destination = this.path(name);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, value, "utf8");
    return destination;
  }
}
