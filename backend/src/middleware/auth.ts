import type { NextFunction, Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../config/auth.js";
import { prisma } from "../database/prisma.js";
import { Errors } from "../utils/errors.js";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  image: string | null;
  role: "student" | "admin";
  isActive: boolean;
}

/* eslint-disable @typescript-eslint/no-namespace */
declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      authUser?: AuthenticatedUser;
    }
  }
}
/* eslint-enable @typescript-eslint/no-namespace */

export async function resolveAuthenticatedUser(req: Request): Promise<AuthenticatedUser | null> {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
  });
  if (!session?.user) {
    return null;
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      name: true,
      image: true,
      role: true,
      isActive: true,
    },
  });

  if (!dbUser) {
    return null;
  }

  return {
    id: dbUser.id,
    email: dbUser.email,
    name: dbUser.name,
    image: dbUser.image,
    role: dbUser.role === "admin" ? "admin" : "student",
    isActive: dbUser.isActive,
  };
}

export async function requireActiveUser(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const user = await resolveAuthenticatedUser(req);
  if (!user) {
    throw Errors.unauthorized("Authentication required");
  }
  if (!user.isActive) {
    throw Errors.accountInactive("Your account has been deactivated by an administrator.");
  }
  req.authUser = user;
  next();
}

export async function requireAdmin(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const user = await resolveAuthenticatedUser(req);
  if (!user) {
    throw Errors.unauthorized("Authentication required");
  }
  if (!user.isActive) {
    throw Errors.accountInactive("Your account has been deactivated by an administrator.");
  }
  if (user.role !== "admin") {
    throw Errors.forbidden("Administrator access required");
  }
  req.authUser = user;
  next();
}

export async function optionalAuthUser(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const user = await resolveAuthenticatedUser(req).catch(() => null);
  if (user && user.isActive) {
    req.authUser = user;
  }
  next();
}
