import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { z } from "zod";
import {
  CapabilitiesSchema,
  DesignIRSchema,
  ElementorOperationBatchSchema,
  QaReportSchema,
  RepairPlanSchema
} from "../packages/contracts/dist/index.js";

const output = path.resolve(import.meta.dirname, "..", "schemas");
await mkdir(output, { recursive: true });
const schemas = {
  "design-ir.schema.json": DesignIRSchema,
  "elementor-operation-batch.schema.json": ElementorOperationBatchSchema,
  "capabilities.schema.json": CapabilitiesSchema,
  "qa-report.schema.json": QaReportSchema,
  "repair-plan.schema.json": RepairPlanSchema
};

for (const [name, schema] of Object.entries(schemas)) {
  const jsonSchema = z.toJSONSchema(schema, { target: "draft-2020-12", reused: "ref" });
  await writeFile(path.join(output, name), `${JSON.stringify(jsonSchema, null, 2)}\n`, "utf8");
}

process.stdout.write(`Generated ${Object.keys(schemas).length} schemas.\n`);
