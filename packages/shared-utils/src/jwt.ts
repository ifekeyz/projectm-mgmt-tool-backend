import jwt from "jsonwebtoken";
import type { JwtPayload } from "@pmtool/shared-types";

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  // Fail loudly at boot, not silently at first request.
  throw new Error("JWT_SECRET env var is required in every service that imports shared-utils/jwt");
}

const ACCESS_TOKEN_TTL = "15m";

export function signAccessToken(payload: JwtPayload): string {
  return jwt.sign(payload, JWT_SECRET as string, { expiresIn: ACCESS_TOKEN_TTL });
}

/**
 * Verifies a JWT locally (no network call to Auth Service).
 * Throws if invalid or expired — callers should catch and respond 401.
 */
export function verifyAccessToken(token: string): JwtPayload {
  return jwt.verify(token, JWT_SECRET as string) as JwtPayload;
}
