"use strict";

const { buildZodSchema, schemaToZod } = require("../src/schemaTransformer");

describe("schemaToZod — primitives", () => {
  test("string", () => expect(schemaToZod({ type: "string" })).toBe("z.string()"));
  test("integer", () => expect(schemaToZod({ type: "integer" })).toBe("z.number().int()"));
  test("number", () => expect(schemaToZod({ type: "number" })).toBe("z.number()"));
  test("boolean", () => expect(schemaToZod({ type: "boolean" })).toBe("z.boolean()"));
  test("null schema", () => expect(schemaToZod({ type: "null" })).toBe("z.null()"));
  test("null input", () => expect(schemaToZod(null)).toBe("z.unknown()"));
});

describe("schemaToZod — strings with constraints", () => {
  test("minLength + maxLength", () => {
    expect(schemaToZod({ type: "string", minLength: 1, maxLength: 100 })).toBe(
      "z.string().min(1).max(100)"
    );
  });
  test("pattern", () => {
    expect(schemaToZod({ type: "string", pattern: "^[a-z]+$" })).toBe(
      "z.string().regex(/^[a-z]+$/)"
    );
  });
  test("pattern with forward slashes is escaped", () => {
    const result = schemaToZod({ type: "string", pattern: "^https?://.*$" });
    expect(result).toBe("z.string().regex(/^https?:\\/\\/.*$/)");
  });
});

describe("schemaToZod — numbers with constraints", () => {
  test("min + max", () => {
    expect(schemaToZod({ type: "number", minimum: 0, maximum: 100 })).toBe(
      "z.number().min(0).max(100)"
    );
  });
  test("integer with min", () => {
    expect(schemaToZod({ type: "integer", minimum: 1 })).toBe("z.number().min(1).int()");
  });
});

describe("schemaToZod — enums", () => {
  test("string enum", () => {
    expect(schemaToZod({ type: "string", enum: ["a", "b", "c"] })).toBe(
      'z.enum(["a", "b", "c"])'
    );
  });
  test("single-value enum becomes literal", () => {
    expect(schemaToZod({ enum: ["only"] })).toBe('z.literal("only")');
  });
  test("mixed enum filters non-string/number values", () => {
    const result = schemaToZod({ enum: ["x", null, "y"] });
    expect(result).toBe('z.enum(["x", "y"])');
  });
  test("numeric enum uses z.union of literals", () => {
    const result = schemaToZod({ type: "integer", enum: [1, 2, 3] });
    expect(result).toBe("z.union([z.literal(1), z.literal(2), z.literal(3)])");
  });
  test("mixed string+number enum uses z.union of literals", () => {
    const result = schemaToZod({ enum: ["active", 0, "inactive", 1] });
    expect(result).toBe('z.union([z.literal("active"), z.literal(0), z.literal("inactive"), z.literal(1)])');
  });
  test("single numeric enum becomes z.literal", () => {
    expect(schemaToZod({ enum: [42] })).toBe("z.literal(42)");
  });
});

describe("schemaToZod — arrays", () => {
  test("array of strings", () => {
    expect(schemaToZod({ type: "array", items: { type: "string" } })).toBe(
      "z.array(z.string())"
    );
  });
  test("array of objects", () => {
    const result = schemaToZod({
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "integer" } },
        required: ["id"],
      },
    });
    expect(result).toBe("z.array(z.object({\n  id: z.number().int()\n}))");
  });
  test("array without items", () => {
    expect(schemaToZod({ type: "array" })).toBe("z.array(z.unknown())");
  });
});

describe("schemaToZod — objects", () => {
  test("object with properties, required subset", () => {
    const result = schemaToZod({
      type: "object",
      properties: {
        name: { type: "string" },
        age: { type: "integer" },
      },
      required: ["name"],
    });
    expect(result).toBe(
      "z.object({\n  name: z.string(),\n  age: z.number().int().optional()\n})"
    );
  });

  test("object with no properties → z.record(z.unknown())", () => {
    expect(schemaToZod({ type: "object" })).toBe("z.record(z.unknown())");
  });

  test("object with additionalProperties schema", () => {
    expect(
      schemaToZod({ type: "object", additionalProperties: { type: "string" } })
    ).toBe("z.record(z.string())");
  });

  test("key with special characters gets quoted", () => {
    const result = schemaToZod({
      type: "object",
      properties: { "x-foo": { type: "string" } },
      required: ["x-foo"],
    });
    expect(result).toContain('"x-foo": z.string()');
  });
});

describe("schemaToZod — oneOf / anyOf", () => {
  test("oneOf two types", () => {
    const result = schemaToZod({
      oneOf: [{ type: "string" }, { type: "number" }],
    });
    expect(result).toBe("z.union([z.string(), z.number()])");
  });

  test("anyOf collapses to single if one variant", () => {
    const result = schemaToZod({ anyOf: [{ type: "boolean" }] });
    expect(result).toBe("z.boolean()");
  });
});

describe("schemaToZod — nullable array type (OpenAPI 3.1)", () => {
  test("['string', 'null'] → z.string().nullable()", () => {
    expect(schemaToZod({ type: ["string", "null"] })).toBe("z.string().nullable()");
  });
});

describe("buildZodSchema", () => {
  test("builds from parameters only", () => {
    const params = [
      { name: "owner", in: "path", required: true, schema: { type: "string" } },
      { name: "limit", in: "query", required: false, schema: { type: "integer" } },
    ];
    const result = buildZodSchema(params, null);
    expect(result).toContain("owner: z.string()");
    expect(result).toContain("limit: z.number().int().optional()");
  });

  test("merges requestBody object properties", () => {
    const params = [
      { name: "repo", in: "path", required: true, schema: { type: "string" } },
    ];
    const body = {
      required: true,
      schema: {
        type: "object",
        properties: {
          title: { type: "string" },
          body: { type: "string" },
        },
        required: ["title"],
      },
    };
    const result = buildZodSchema(params, body);
    expect(result).toContain("repo: z.string()");
    expect(result).toContain("title: z.string()");
    expect(result).toContain("body: z.string().optional()");
  });

  test("empty params + no body → z.object({})", () => {
    expect(buildZodSchema([], null)).toBe("z.object({})");
  });

  test("array body becomes body field", () => {
    const body = {
      required: true,
      schema: { type: "array", items: { type: "string" } },
    };
    const result = buildZodSchema([], body);
    expect(result).toContain("body: z.array(z.string())");
  });

  test("body property colliding with param name gets body_ prefix", () => {
    const params = [
      { name: "id", in: "path", required: true, schema: { type: "string" } },
    ];
    const body = {
      required: true,
      schema: {
        type: "object",
        properties: { id: { type: "integer" }, title: { type: "string" } },
        required: ["id", "title"],
      },
    };
    const result = buildZodSchema(params, body);
    expect(result).toContain("id: z.string()"); // path param kept
    expect(result).toContain("body_id: z.number()"); // body property prefixed
    expect(result).toContain("title: z.string()"); // no collision
  });

  test("readOnly properties in body are skipped", () => {
    const body = {
      required: true,
      schema: {
        type: "object",
        properties: {
          id: { type: "integer", readOnly: true },
          name: { type: "string" },
        },
        required: ["name"],
      },
    };
    const result = buildZodSchema([], body);
    expect(result).not.toContain("id:");
    expect(result).toContain("name: z.string()");
  });
});
