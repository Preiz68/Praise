import { config as loadDotenv } from "dotenv";
import { z } from "zod";

loadDotenv({ path: ".env.local" });
loadDotenv();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DIRECT_URL: z.string().optional(),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters")
    .default("development-only-secret-change-in-production-32chars"),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:4000"),
  FRONTEND_URL: z.string().default("http://localhost:3000"),
  // Optional Firebase scrypt migration parameters
  FIREBASE_SCRYPT_SIGNER_KEY: z.string().optional(),
  FIREBASE_SCRYPT_SALT_SEPARATOR: z.string().optional(),
  FIREBASE_SCRYPT_ROUNDS: z.coerce.number().int().optional(),
  FIREBASE_SCRYPT_MEM_COST: z.coerce.number().int().optional(),
});

function loadEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error("Invalid backend environment configuration:", parsed.error.flatten().fieldErrors);
    throw new Error("Invalid backend environment configuration");
  }
  return parsed.data;
}

export const env = loadEnv();

export function getTrustedOrigins(): string[] {
  const configured = env.FRONTEND_URL.split(",")
    .map((u) => u.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  if (env.NODE_ENV !== "production") {
    for (const devOrigin of ["http://localhost:3000", "http://127.0.0.1:3000"]) {
      if (!configured.includes(devOrigin)) {
        configured.push(devOrigin);
      }
    }
  }

  return configured;
}
