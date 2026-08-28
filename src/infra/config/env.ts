import { z } from "zod";

/**
 * Validated environment. Anything the app needs from the outside world is
 * declared and parsed here once, so the rest of the code reads typed config
 * instead of poking at process.env.
 */
const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().default(3000),
  APP_URL: z.string().url().default("http://localhost:3000"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  AUTH_SECRET: z.string().min(1, "AUTH_SECRET is required"),

  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_DIR: z.string().default("uploads"),
  STORAGE_PUBLIC_BASE_URL: z.string().default("/api/files"),

  // S3-compatible storage (used when STORAGE_DRIVER=s3).
  S3_ENDPOINT: z.string().default(""),
  S3_REGION: z.string().default("auto"),
  S3_BUCKET: z.string().default(""),
  S3_ACCESS_KEY_ID: z.string().default(""),
  S3_SECRET_ACCESS_KEY: z.string().default(""),
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),

  ASAAS_API_URL: z.string().url().default("https://sandbox.asaas.com/api/v3"),
  ASAAS_API_KEY: z.string().default(""),
  ASAAS_WEBHOOK_TOKEN: z.string().default(""),

  CLICKSIGN_API_URL: z.string().url().default("https://sandbox.clicksign.com"),
  CLICKSIGN_API_TOKEN: z.string().default(""),
  CLICKSIGN_WEBHOOK_SECRET: z.string().default(""),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

export const env = loadEnv();
