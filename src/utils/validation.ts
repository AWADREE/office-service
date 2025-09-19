import Ajv from "ajv";
import { ServiceError } from "./errors";

const schema = {
  type: "object",
  required: ["file_template"],
  properties: {
    file_template: { type: "string", minLength: 1 },
    data: { type: ["object", "null"] },
    options: {
      type: "object",
      properties: {
        strict: { type: "boolean" },
        locale: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  additionalProperties: false,
};

const ajv = new Ajv({ allErrors: true });
const validateFn = ajv.compile(schema as any);

export function validateBody(body: any) {
  const valid = validateFn(body);
  if (!valid) {
    throw new ServiceError(
      "VALIDATION_ERROR",
      ajv.errorsText(validateFn.errors)
    );
  }
  return body;
}
