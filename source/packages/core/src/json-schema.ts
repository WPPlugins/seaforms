/**
 * The schemas as JSON Schema (draft 2020-12), drawn from the zod validators themselves, so they can
 * never say something the validator doesn't. `schema/form.schema.json` and `schema/live.schema.json`
 * are these, written by `pnpm json-schema` for editors (a test keeps them in step); the MCP server's
 * form_schema tool serves `formJsonSchema()` to AI tools.
 */
import { z } from "zod";
import { FormDefinition, LiveConfig } from "./schema.ts";

const draw = (schema: z.ZodType, name: string, title: string) =>
  ({ ...z.toJSONSchema(schema, { target: "draft-2020-12", unrepresentable: "any" }), title, $id: `https://seaforms.io/schema/v1/${name}` });

/** A FormDefinition's JSON Schema: every key, type and allowed value the validator accepts. */
export const formJsonSchema = () => draw(FormDefinition, "form.schema.json", "Seaforms form definition (schemaVersion 1)");
/**
 * The same, as someone writes a definition to make or save a form: `locale` and `timezone` can be
 * left out, and the form takes its site's (or keeps the ones it has).
 */
export function authoredJsonSchema() {
  const s = formJsonSchema() as ReturnType<typeof formJsonSchema> & { required?: string[] };
  return { ...s, required: s.required?.filter((k) => k !== "locale" && k !== "timezone") };
}
/** A LiveConfig's JSON Schema. */
export const liveJsonSchema = () => draw(LiveConfig, "live.schema.json", "Seaforms live config");
