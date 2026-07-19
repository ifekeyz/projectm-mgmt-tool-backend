import { randomUUID } from "crypto";
import { redis } from "../lib/redis";

const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

function refreshKey(userId: string, tokenId: string): string {
  return `refresh:${userId}:${tokenId}`;
}

/**
 * Issues a new refresh token, stores it in Redis with a TTL (Redis handles
 * expiry natively — no cleanup job needed), and returns the opaque token
 * the client should store. The token itself encodes userId + tokenId so
 * we can look it up without a DB round trip.
 */
export async function issueRefreshToken(userId: string): Promise<string> {
  const tokenId = randomUUID();
  await redis.set(refreshKey(userId, tokenId), "1", "EX", REFRESH_TOKEN_TTL_SECONDS);
  return `${userId}.${tokenId}`;
}

/**
 * Validates a refresh token exists in Redis. Returns the userId if valid,
 * null otherwise. Does NOT rotate — caller decides whether to rotate.
 */
export async function validateRefreshToken(token: string): Promise<string | null> {
  const [userId, tokenId] = token.split(".");
  if (!userId || !tokenId) return null;

  const exists = await redis.get(refreshKey(userId, tokenId));
  if (!exists) return null;
  return userId;
}

/** Rotates a refresh token: deletes the old one, issues a fresh one. */
export async function rotateRefreshToken(oldToken: string): Promise<string | null> {
  const [userId, tokenId] = oldToken.split(".");
  if (!userId || !tokenId) return null;

  const exists = await redis.get(refreshKey(userId, tokenId));
  if (!exists) return null;

  await redis.del(refreshKey(userId, tokenId));
  return issueRefreshToken(userId);
}

/** Deletes a single refresh token (logout on this device). */
export async function revokeRefreshToken(token: string): Promise<void> {
  const [userId, tokenId] = token.split(".");
  if (!userId || !tokenId) return;
  await redis.del(refreshKey(userId, tokenId));
}

/**
 * Deletes all refresh tokens for a user (logout everywhere).
 * NOTE: uses KEYS, which is O(N) over the keyspace — fine at this scale.
 * If the keyspace grows large, switch to SCAN with a cursor instead.
 */
export async function revokeAllRefreshTokens(userId: string): Promise<void> {
  const keys = await redis.keys(refreshKey(userId, "*"));
  if (keys.length > 0) {
    await redis.del(...keys);
  }
}
