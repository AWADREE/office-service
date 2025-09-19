export function httpStatusFor(code) {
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
}

export class ServiceError extends Error {
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export function isServiceError(e) {
  return !!e && typeof e === "object" && "code" in e;
}
