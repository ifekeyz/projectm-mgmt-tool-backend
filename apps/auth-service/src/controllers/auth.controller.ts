import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { signAccessToken, publishActivity } from "@pmtool/shared-utils";
import type { JwtPayload } from "@pmtool/shared-types";
import { prisma } from "../lib/prisma";
import {
  issueRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
} from "../services/token.service";

const SALT_ROUNDS = 10;

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

function toJwtPayload(user: { id: string; email: string; role: "ADMIN" | "MEMBER" }): JwtPayload {
  return { userId: user.id, email: user.email, role: user.role };
}

export async function register(req: Request, res: Response) {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const { email, password, name } = parsed.data;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return res.status(409).json({ error: "A user with this email already exists" });
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  const user = await prisma.user.create({
    data: { email, passwordHash, name },
  });

  await publishActivity({
    actorId: user.id,
    action: "USER_REGISTERED",
    entityType: "User",
    entityId: user.id,
  });

  const accessToken = signAccessToken(toJwtPayload(user));
  const refreshToken = await issueRefreshToken(user.id);

  return res.status(201).json({
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
    accessToken,
    refreshToken,
  });
}

export async function login(req: Request, res: Response) {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const { email, password } = parsed.data;

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    return res.status(401).json({ error: "Invalid email or password" });
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    return res.status(401).json({ error: "Invalid email or password" });
  }

  const accessToken = signAccessToken(toJwtPayload(user));
  const refreshToken = await issueRefreshToken(user.id);

  return res.json({
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
    accessToken,
    refreshToken,
  });
}

export async function refresh(req: Request, res: Response) {
  const { refreshToken } = req.body ?? {};
  if (!refreshToken || typeof refreshToken !== "string") {
    return res.status(400).json({ error: "refreshToken is required" });
  }

  const newRefreshToken = await rotateRefreshToken(refreshToken);
  if (!newRefreshToken) {
    return res.status(401).json({ error: "Invalid or expired refresh token" });
  }

  const userId = newRefreshToken.split(".")[0];
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    return res.status(401).json({ error: "User no longer exists" });
  }

  const accessToken = signAccessToken(toJwtPayload(user));

  return res.json({ accessToken, refreshToken: newRefreshToken });
}

export async function logout(req: Request, res: Response) {
  const { refreshToken } = req.body ?? {};
  if (refreshToken && typeof refreshToken === "string") {
    await revokeRefreshToken(refreshToken);
  }
  return res.status(204).send();
}

export async function me(req: Request, res: Response) {
  // req.user is attached by the requireAuth middleware
  const payload = (req as Request & { user?: JwtPayload }).user;
  if (!payload) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const user = await prisma.user.findUnique({ where: { id: payload.userId } });
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }

  return res.json({ id: user.id, email: user.email, name: user.name, role: user.role });
}

/**
 * Lists all users in the workspace. Added specifically so other parts of
 * the product (Teams directory, task assignee dropdown, @mention picker,
 * channel member picker) have a directory to read from — none of those
 * need anything beyond id/name/email/role, so passwordHash is never
 * selected here.
 */
export async function listUsers(_req: Request, res: Response) {
  const users = await prisma.user.findMany({
    select: { id: true, email: true, name: true, role: true },
    orderBy: { name: "asc" },
  });
  return res.json(users);
}
