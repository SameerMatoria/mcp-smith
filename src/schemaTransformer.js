"use strict";

/**
 * Converts OpenAPI/JSON Schema objects into Zod schema strings.
 * All functions return a string of valid TypeScript/Zod code.
 * Never throws — falls back to z.unknown() with a warning.
 */

/**
 * Converts a full OpenAPI parameter list + optional requestBody into
 * a single Zod object schema string:
 *   z.object({ foo: z.string(), bar: z.number().optional() })
 *
 * @param {Array} parameters - normalized parameter objects from specParser
 * @param {object|null} requestBody - normalized requestBody from specParser
 * @returns {string} Zod schema string
 */
function buildZodSchema(parameters, requestBody) {
  const fields = {};

  // Path + query + header params
  for (const param of parameters || []) {
    const zodType = schemaToZod(param.schema || { type: "string" }, param.name);
    fields[param.name] = param.required ? zodType : `${zodType}.optional()`;
  }

  // Request body — flatten top-level object properties into the schema
  // Guard: body properties that collide with param names get prefixed with "body_"
  if (requestBody && requestBody.schema) {
    const bodySchema = requestBody.schema;

    if (bodySchema.type === "object" && bodySchema.properties) {
      const requiredFields = new Set(bodySchema.required || []);
      for (const [propName, propSchema] of Object.entries(bodySchema.properties)) {
        // Skip readOnly properties — they shouldn't appear in request schemas
        if (propSchema && propSchema.readOnly) continue;
        const safeName = fields[propName] !== undefined ? `body_${propName}` : propName;
        const zodType = schemaToZod(propSchema, safeName);
        fields[safeName] = requiredFields.has(propName) ? zodType : `${zodType}.optional()`;
      }
    } else if (bodySchema.type === "array") {
      // Body is an array — expose as a single "body" field
      fields["body"] = requestBody.required
        ? schemaToZod(bodySchema, "body")
        : `${schemaToZod(bodySchema, "body")}.optional()`;
    } else {
      // Scalar or unknown body type
      fields["body"] = requestBody.required ? schemaToZod(bodySchema, "body") : `${schemaToZod(bodySchema, "body")}.optional()`;
    }
  }

  if (Object.keys(fields).length === 0) {
    return "z.object({})";
  }

  const entries = Object.entries(fields)
    .map(([key, val]) => `  ${sanitizeKey(key)}: ${val}`)
    .join(",\n");

  return `z.object({\n${entries}\n})`;
}

/**
 * Converts a single JSON Schema node to a Zod expression string.
 *
 * @param {object} schema - JSON Schema object
 * @param {string} [fieldName] - name hint for warnings
 * @returns {string}
 */
function schemaToZod(schema, fieldName = "field") {
  if (!schema || typeof schema !== "object") {
    return "z.unknown()";
  }

  try {
    return convertSchema(schema, fieldName);
  } catch (err) {
    console.warn(
      `[mcp-smith] Warning: could not convert schema for "${fieldName}" — ${err.message}. Using z.unknown().`
    );
    return "z.unknown()";
  }
}

function convertSchema(schema, fieldName) {
  // Handle nullable wrapper (OpenAPI 3.1 style: { type: ["string", "null"] })
  if (Array.isArray(schema.type)) {
    const nonNull = schema.type.filter((t) => t !== "null");
    const isNullable = schema.type.includes("null");
    const base =
      nonNull.length === 1
        ? convertSchema({ ...schema, type: nonNull[0] }, fieldName)
        : "z.unknown()";
    return isNullable ? `${base}.nullable()` : base;
  }

  // oneOf / anyOf → z.union
  if (schema.oneOf || schema.anyOf) {
    const variants = (schema.oneOf || schema.anyOf)
      .map((s, i) => schemaToZod(s, `${fieldName}_variant${i}`))
      .filter((s) => s !== "z.unknown()");

    if (variants.length === 0) return "z.unknown()";
    if (variants.length === 1) return variants[0];
    return `z.union([${variants.join(", ")}])`;
  }

  // allOf → merge into object (best-effort)
  if (schema.allOf) {
    const parts = schema.allOf.filter((s) => s.type === "object" || s.properties);
    if (parts.length === 0) return "z.unknown()";
    // Merge all properties
    const merged = { type: "object", properties: {}, required: [] };
    for (const part of parts) {
      Object.assign(merged.properties, part.properties || {});
      merged.required.push(...(part.required || []));
    }
    return convertSchema(merged, fieldName);
  }

  // Enum (must come before type checks)
  if (schema.enum && schema.enum.length > 0) {
    const filtered = schema.enum.filter((v) => typeof v === "string" || typeof v === "number");

    if (filtered.length === 0) return "z.unknown()";
    if (filtered.length === 1) {
      const v = filtered[0];
      return typeof v === "string" ? `z.literal("${escapeString(v)}")` : `z.literal(${v})`;
    }

    const hasNumbers = filtered.some((v) => typeof v === "number");
    if (hasNumbers) {
      // z.enum() only supports strings — use z.union([z.literal(...)]) for mixed/numeric enums
      const literals = filtered.map((v) =>
        typeof v === "string" ? `z.literal("${escapeString(v)}")` : `z.literal(${v})`
      );
      return `z.union([${literals.join(", ")}])`;
    }

    const values = filtered.map((v) => `"${escapeString(v)}"`);
    return `z.enum([${values.join(", ")}])`;
  }

  const type = schema.type;

  switch (type) {
    case "string":
      return buildStringSchema(schema);

    case "integer":
    case "number":
      return buildNumberSchema(schema);

    case "boolean":
      return "z.boolean()";

    case "null":
      return "z.null()";

    case "array": {
      if (schema.items) {
        const itemType = schemaToZod(schema.items, `${fieldName}_item`);
        return `z.array(${itemType})`;
      }
      return "z.array(z.unknown())";
    }

    case "object": {
      return buildObjectSchema(schema, fieldName);
    }

    default: {
      // No type specified — try to infer
      if (schema.properties) {
        return buildObjectSchema(schema, fieldName);
      }
      if (schema.items) {
        return `z.array(${schemaToZod(schema.items, `${fieldName}_item`)})`;
      }
      if (schema.additionalProperties) {
        return `z.record(${schemaToZod(schema.additionalProperties, `${fieldName}_value`)})`;
      }
      console.warn(
        `[mcp-smith] Warning: unrecognized schema type "${type}" for "${fieldName}" — using z.unknown()`
      );
      return "z.unknown()";
    }
  }
}

function buildStringSchema(schema) {
  let zod = "z.string()";
  if (schema.format === "date-time" || schema.format === "date") {
    // Keep as string, add a comment hint (not enforced)
    zod = "z.string()";
  }
  if (schema.minLength !== undefined) zod += `.min(${schema.minLength})`;
  if (schema.maxLength !== undefined) zod += `.max(${schema.maxLength})`;
  if (schema.pattern) {
    // Validate the regex is safe before embedding
    const safePattern = schema.pattern.replace(/(?<!\\)\//g, "\\/");
    try {
      new RegExp(safePattern);
    } catch {
      // Skip invalid regex patterns rather than generating broken code
      console.warn(`[mcp-smith] Warning: skipping invalid regex pattern: ${schema.pattern}`);
      return zod;
    }
    // Reject patterns longer than 200 chars to mitigate ReDoS
    if (safePattern.length > 200) {
      console.warn(`[mcp-smith] Warning: skipping overly long regex pattern (${safePattern.length} chars)`);
      return zod;
    }
    zod += `.regex(/${safePattern}/)`;
  }
  return zod;
}

function buildNumberSchema(schema) {
  let zod = "z.number()";
  if (schema.minimum !== undefined) zod += `.min(${schema.minimum})`;
  if (schema.maximum !== undefined) zod += `.max(${schema.maximum})`;
  if (schema.type === "integer") zod += ".int()";
  return zod;
}

function buildObjectSchema(schema, fieldName) {
  const props = schema.properties;
  const additional = schema.additionalProperties;

  // Object with no properties — record or plain unknown
  if (!props || Object.keys(props).length === 0) {
    if (additional && typeof additional === "object") {
      return `z.record(${schemaToZod(additional, `${fieldName}_value`)})`;
    }
    return "z.record(z.unknown())";
  }

  const required = new Set(schema.required || []);
  const entries = Object.entries(props).map(([key, propSchema]) => {
    const zodType = schemaToZod(propSchema, key);
    const field = required.has(key) ? zodType : `${zodType}.optional()`;
    return `  ${sanitizeKey(key)}: ${field}`;
  });

  return `z.object({\n${entries.join(",\n")}\n})`;
}

/**
 * Sanitizes an object key for use in a TypeScript object literal.
 * Keys with special characters are quoted.
 */
function sanitizeKey(key) {
  if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key)) return key;
  return `"${escapeString(key)}"`;
}

function escapeString(str) {
  return String(str).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

module.exports = { buildZodSchema, schemaToZod };
