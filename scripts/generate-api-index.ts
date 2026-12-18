/**
 * Generates docs/api-index.json — a machine-readable index of every mounted
 * tRPC procedure (name, query/mutation/subscription type, and top-level input
 * keys). Keeps API documentation in sync with the actual router tree.
 *
 * Usage: pnpm api:index
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { appRouter } from "../server/routers";

type AnyDef = {
  type?: string;
  inputs?: unknown[];
};

type AnyProc = { _def?: AnyDef };

function inputKeysOf(proc: AnyProc): string[] {
  try {
    const inputs = proc._def?.inputs;
    if (!Array.isArray(inputs) || inputs.length === 0) return [];
    const schema = inputs[0] as {
      shape?: Record<string, unknown>;
      _def?: {
        shape?: (() => Record<string, unknown>) | Record<string, unknown>;
      };
    };
    if (schema?.shape && typeof schema.shape === "object") {
      return Object.keys(schema.shape);
    }
    const defShape = schema?._def?.shape;
    if (typeof defShape === "function") {
      return Object.keys(defShape());
    }
    if (defShape && typeof defShape === "object") {
      return Object.keys(defShape);
    }
    return [];
  } catch {
    return [];
  }
}

async function main() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const outPath = path.resolve(__dirname, "..", "docs", "api-index.json");

  const procedures = (
    appRouter as unknown as {
      _def: { procedures: Record<string, AnyProc> };
    }
  )._def.procedures;

  const entries = Object.entries(procedures)
    .map(([name, proc]) => {
      const inputKeys = inputKeysOf(proc);
      return {
        name,
        type: proc._def?.type ?? "unknown",
        hasInput: inputKeys.length > 0,
        inputKeys,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const doc = {
    generatedBy: "scripts/generate-api-index.ts",
    router: "server/routers.ts",
    count: entries.length,
    procedures: entries,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + "\n");
  console.log(`Wrote ${entries.length} procedures to ${outPath}`);
}

main().catch(err => {
  console.error("Failed to generate API index:", err);
  process.exit(1);
});
