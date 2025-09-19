export type ErrorCode =
  | "VALIDATION_ERROR"
  | "TEMPLATE_NOT_FOUND"
  | "MISSING_PLACEHOLDER_DATA"
  | "RENDER_FAILURE"
  | "CONVERSION_FAILURE"
  | "INTERNAL_ERROR";

export class ServiceError extends Error {
  code: ErrorCode;
  details?: any;
  constructor(code: ErrorCode, message: string, details?: any) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export const httpStatusFor = (code: ErrorCode): number => {
  switch (code) {
    case "VALIDATION_ERROR":
      return 400;
    case "TEMPLATE_NOT_FOUND":
      return 404;
    case "MISSING_PLACEHOLDER_DATA":
      return 422;
    case "RENDER_FAILURE":
    case "CONVERSION_FAILURE":
      return 500;
    default:
      return 500;
  }
};

export function isServiceError(e: any): e is ServiceError {
  return !!e && typeof e === "object" && "code" in e;
}
