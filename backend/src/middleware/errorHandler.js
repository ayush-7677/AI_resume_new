import multer from "multer";
import { ZodError } from "zod";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";
import { formatZodError } from "./validate.js";

export function notFound(req, _res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
}

export function errorHandler(error, _req, res, _next) {
  let statusCode = Number(error.statusCode || error.status) || 500;
  let message = error.message || "Something went wrong.";
  let details = error.details;

  if (error instanceof ZodError) {
    statusCode = 400;
    message = "The request could not be validated.";
    details = formatZodError(error);
  } else if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      statusCode = 413;
      message = "That PDF is too large. The maximum file size is 5 MB.";
    } else {
      statusCode = 400;
      message = `Upload error: ${error.message}`;
    }
  } else if (error.type === "entity.parse.failed") {
    statusCode = 400;
    message = "The request body contains invalid JSON.";
  } else if (error.type === "entity.too.large" || statusCode === 413) {
    statusCode = 413;
    message = "The request body is too large.";
  } else if (error.name === "ValidationError" && error.errors) {
    statusCode = 400;
    message = "Some of the provided data is invalid.";
    details = Object.values(error.errors).map((item) => ({
      field: item.path,
      message: item.message,
    }));
  } else if (error.name === "CastError") {
    statusCode = 400;
    message = `Invalid value for ${error.path}.`;
  } else if (error.code === 11000) {
    statusCode = 409;
    const field = Object.keys(error.keyValue || {})[0] || "field";
    message =
      field === "email"
        ? "An account with this email already exists."
        : `A duplicate value already exists for ${field}.`;
  }

  if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) {
    statusCode = 500;
  }

  // Never expose internal error text or details for unexpected server errors.
  if (statusCode >= 500 && !error.isOperational) {
    message = "Something went wrong. Please try again later.";
    details = undefined;
  }

  if (statusCode >= 500) {
    console.error("[error]", error);
  }

  const payload = { message };
  if (details) payload.errors = details;
  if (env.NODE_ENV === "development" && statusCode >= 500) {
    payload.stack = error.stack;
  }

  res.status(statusCode).json(payload);
}
