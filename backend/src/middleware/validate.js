import { ZodError } from "zod";
import { AppError } from "../utils/AppError.js";

export const validate = (schema, source = "body") => (req, _res, next) => {
  // Multipart requests with no text fields leave req.body undefined; treat it
  // as an empty object so optional-body schemas validate cleanly and handlers
  // can return their domain-specific 400 message.
  const input = req[source] ?? (source === "body" ? {} : undefined);
  const result = schema.safeParse(input);

  if (!result.success) {
    const errors = result.error.issues.map((issue) => ({
      field: issue.path.join(".") || source,
      message: issue.message,
    }));
    next(new AppError("Please check the highlighted fields and try again.", 400, errors));
    return;
  }

  if (source === "query") {
    req.validatedQuery = result.data;
  } else {
    req[source] = result.data;
  }

  next();
};

export function formatZodError(error) {
  if (!(error instanceof ZodError)) return undefined;
  return error.issues.map((issue) => ({
    field: issue.path.join("."),
    message: issue.message,
  }));
}
