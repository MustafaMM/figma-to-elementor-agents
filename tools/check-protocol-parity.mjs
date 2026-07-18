import { readFile } from "node:fs/promises";
import process from "node:process";
import { URL } from "node:url";
import {
  AllowedControlSchema,
  AllowedWidgetSchema,
  ResponsiveControlSchema
} from "../packages/contracts/dist/index.js";

const php = await readFile(new URL("../wordpress/figma-to-elementor-agent/includes/class-fte-validator.php", import.meta.url), "utf8");

function phpConstant(name) {
  const match = php.match(new RegExp(`public const ${name} = array\\(([\\s\\S]*?)\\);`));
  if (!match) throw new Error(`Could not find PHP protocol constant ${name}.`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((item) => item[1]).sort();
}

function assertSame(name, typescript, phpValues) {
  const expected = [...typescript].sort();
  if (JSON.stringify(expected) !== JSON.stringify(phpValues)) {
    throw new Error(`${name} differs between TypeScript and PHP.\nTypeScript: ${expected.join(", ")}\nPHP: ${phpValues.join(", ")}`);
  }
}

assertSame("widgets", AllowedWidgetSchema.options, phpConstant("WIDGETS"));
assertSame("controls", AllowedControlSchema.options, phpConstant("CONTROLS"));
assertSame("responsive controls", ResponsiveControlSchema.options, phpConstant("RESPONSIVE_CONTROLS"));

process.stdout.write("TypeScript and PHP protocol allowlists match.\n");
