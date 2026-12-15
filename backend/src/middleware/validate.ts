import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";
import { Errors } from "../utils/errors.js";

export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      throw Errors.validation("Invalid request payload", parsed.error.flatten());
    }
    req.body = parsed.data;
    next();
  };
}

export function validateQuery<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      throw Errors.validation("Invalid query parameters", parsed.error.flatten());
    }
    resLocalsQuery(req, parsed.data);
    next();
  };
}

function resLocalsQuery(req: Request, data: unknown) {
  (req as Request & { validatedQuery?: unknown }).validatedQuery = data;
}
