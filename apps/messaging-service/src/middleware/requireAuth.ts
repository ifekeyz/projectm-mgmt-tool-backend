import type { Request, Response, NextFunction } from "express";
import { verifyAccessToken } from "@pmtool/shared-utils";
import type { JwtPayload } from "@pmtool/shared-types";

export interface AuthedRequest extends Request {
  user?: JwtPayload;
}

/** Verifies the JWT locally — no network call back to Auth Service. */
export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or malformed Authorization header" });
  }

  const token = header.slice("Bearer ".length);
  try {
    req.user = verifyAccessToken(token);
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}
