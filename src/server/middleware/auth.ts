import type { NextFunction, Request, Response } from "express";
import type { Container } from "../../processors";
import type { Session, User } from "../../types";
import { forbidden, unauthorized } from "../../utils/errors";

export const SESSION_COOKIE = "vipani_sid";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: { user: User; session: Session; token: string };
    }
  }
}

/** Resolve the session cookie (if any) on every request. Never trusts client-provided identity. */
export function attachSession(c: Container) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const found = c.users.validateSession(token);
    if (found && token) req.auth = { ...found, token };
    next();
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) return next(unauthorized());
  next();
}

export function requireRoles(...roles: Array<NonNullable<User["role"]>>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(unauthorized());
    if (!req.auth.user.role || !roles.includes(req.auth.user.role)) return next(forbidden());
    next();
  };
}

export const actorOf = (req: Request) => req.auth?.user ?? null;
export const mustActor = (req: Request) => {
  if (!req.auth) throw unauthorized();
  return req.auth.user;
};
