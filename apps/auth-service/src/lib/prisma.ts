import { PrismaClient } from "@prisma/client";

// Reused across the process instead of creating a new client per request.
export const prisma = new PrismaClient();
