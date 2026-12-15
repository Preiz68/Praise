import "dotenv/config";
import { z } from "zod";

function cleanEnvString(val: unknown): string | undefined {
  if (typeof val !== "string") return undefined;
  let cleaned = val.trim();
  while (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned || undefined;
}

function normalizeUrlEnv(val: unknown, fallback: string): string {
  const cleaned = cleanEnvString(val) ?? fallback;
  if (/^https?:\/\//i.test(cleaned)) {
    return cleaned.replace(/\/+$/, "");
  }
  return `https://${cleaned.replace(/\/+$/, "")}`;
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DIRECT_URL: z.string().optional(),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters")
    .default("development-only-secret-change-in-production-32chars"),
  BETTER_AUTH_URL: z.string().url(),
  FRONTEND_URL: z.string().default("http://localhost:3000"),
  // Optional Firebase scrypt migration parameters
  FIREBASE_SCRYPT_SIGNER_KEY: z.string().optional(),
  FIREBASE_SCRYPT_SALT_SEPARATOR: z.string().optional(),
  FIREBASE_SCRYPT_ROUNDS: z.coerce.number().int().optional(),
  FIREBASE_SCRYPT_MEM_COST: z.coerce.number().int().optional(),
});

function loadEnv() {
  const vercelFallback =
    cleanEnvString(process.env.VERCEL_PROJECT_PRODUCTION_URL) ??
    cleanEnvString(process.env.VERCEL_URL) ??
    "http://localhost:4000";

  const raw = {
    ...process.env,
    DATABASE_URL: cleanEnvString(process.env.DATABASE_URL),
    DIRECT_URL: cleanEnvString(process.env.DIRECT_URL),
    BETTER_AUTH_SECRET: cleanEnvString(process.env.BETTER_AUTH_SECRET),
    BETTER_AUTH_URL: normalizeUrlEnv(process.env.BETTER_AUTH_URL, vercelFallback),
    FRONTEND_URL: cleanEnvString(process.env.FRONTEND_URL) ?? "http://localhost:3000",
  };

  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = parsed.error.flatten().fieldErrors;
    console.error("Invalid backend environment configuration:", fieldErrors);
    const badKeys = Object.keys(fieldErrors).join(", ");
    throw new Error(`Invalid backend environment configuration (${badKeys})`);
  }
  return parsed.data;
}

export const env = loadEnv();

export function getTrustedOrigins(): string[] {
  const configured = env.FRONTEND_URL.split(",")
    .map((u) => {
      const cleaned = cleanEnvString(u);
      if (!cleaned) return "";
      return /^https?:\/\//i.test(cleaned)
        ? cleaned.replace(/\/+$/, "")
        : `https://${cleaned.replace(/\/+$/, "")}`;
    })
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
