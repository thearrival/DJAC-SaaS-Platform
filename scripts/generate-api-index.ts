/**
 * Generates machine-readable API documentation directly from the tRPC router:
 *
 *   docs/api-index.json — every mounted procedure (name, query/mutation type,
 *                         top-level input keys)
 *   docs/openapi.json   — OpenAPI 3.1 document (input JSON Schemas per procedure)
 *
 * Usage: pnpm api:index
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { appRouter } from "../server/routers";

type AnyDef = {
  type?: string;
  inputs?: unknown[];
};

type AnyProc = { _def?: AnyDef };

function inputSchemaOf(proc: AnyProc): unknown {
  const inputs = proc._def?.inputs;
  if (!Array.isArray(inputs) || inputs.length === 0) return undefined;
  return inputs[0];
}

function inputKeysOf(schema: unknown): string[] {
  try {
    if (!schema || typeof schema !== "object") return [];
    const s = schema as {
      shape?: Record<string, unknown>;
      _def?: {
        shape?: (() => Record<string, unknown>) | Record<string, unknown>;
      };
    };
    if (s.shape && typeof s.shape === "object") return Object.keys(s.shape);
    const defShape = s._def?.shape;
    if (typeof defShape === "function") return Object.keys(defShape());
    if (defShape && typeof defShape === "object") return Object.keys(defShape);
    return [];
  } catch {
    return [];
  }
}

function toJsonSchema(schema: unknown): Record<string, unknown> | null {
  if (!schema) return null;
  try {
    const out = z.toJSONSchema(schema as never) as Record<string, unknown>;
    // OpenAPI 3.1 already implies the 2020-12 dialect; drop the meta field.
    delete out.$schema;
    return out;
  } catch {
    return null;
  }
}

async function main() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const docsDir = path.resolve(__dirname, "..", "docs");

  const procedures = (
    appRouter as unknown as {
      _def: { procedures: Record<string, AnyProc> };
    }
  )._def.procedures;

  const entries = Object.entries(procedures)
    .map(([name, proc]) => {
      const schema = inputSchemaOf(proc);
      const inputKeys = inputKeysOf(schema);
      return {
        name,
        type: proc._def?.type ?? "unknown",
        hasInput: inputKeys.length > 0,
        inputKeys,
        jsonSchema: toJsonSchema(schema),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  // ── docs/api-index.json ────────────────────────────────────────────────────
  const indexDoc = {
    generatedBy: "scripts/generate-api-index.ts",
    router: "server/routers.ts",
    count: entries.length,
    procedures: entries.map(({ jsonSchema: _jsonSchema, ...entry }) => entry),
  };
  fs.mkdirSync(docsDir, { recursive: true });
  fs.writeFileSync(
    path.join(docsDir, "api-index.json"),
    JSON.stringify(indexDoc, null, 2) + "\n"
  );

  // ── docs/openapi.json ──────────────────────────────────────────────────────
  const errorResponse = (description: string) => ({
    description,
    content: {
      "application/json": {
        schema: {
          type: "object",
          properties: { message: { type: "string" } },
        },
      },
    },
  });

  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of entries) {
    const method = e.type === "mutation" ? "post" : "get";
    const tag = e.name.split(".")[0] ?? "root";
    const operation: Record<string, unknown> = {
      operationId: e.name,
      tags: [tag],
      summary: `${e.name} (${e.type})`,
      description:
        "tRPC procedure. Invoke via `/api/trpc/" +
        e.name +
        '` using the superjson envelope (`{"json": <input>}`) for single calls or `/api/trpc/<a>,<b>?batch=1` for batches.',
      responses: {
        "200": { description: "Successful tRPC result" },
        "400": errorResponse("Invalid input or bad request"),
        "401": errorResponse("Unauthorized"),
        "429": errorResponse("Rate limited"),
        "500": errorResponse("Server error"),
      },
    };
    if (e.jsonSchema) {
      operation.requestBody = {
        required: e.inputKeys.length > 0,
        content: { "application/json": { schema: e.jsonSchema } },
      };
    }
    paths[`/api/trpc/${e.name}`] = { [method]: operation };
  }

  const openapi = {
    openapi: "3.1.0",
    info: {
      title: "DJAC tRPC API",
      version: "1.0.0",
      description:
        "Generated from the mounted tRPC router. Authentication uses the session cookie, API key header (`x-djac-api-key`), or OAuth session. Input schemas are converted from the runtime Zod validators; response envelopes are tRPC/superjson.",
    },
    servers: [{ url: "https://app.yalla-hack.ae" }],
    paths,
  };
  fs.writeFileSync(
    path.join(docsDir, "openapi.json"),
    JSON.stringify(openapi, null, 2) + "\n"
  );

  const withSchemas = entries.filter(e => e.jsonSchema).length;
  console.log(
    `Wrote ${entries.length} procedures to docs/api-index.json and docs/openapi.json (${withSchemas} with input schemas)`
  );
}

main().catch(err => {
  console.error("Failed to generate API index:", err);
  process.exit(1);
});
