import "dotenv/config";
import { isIP } from "node:net";
import { z } from "zod";

export const isServerless = process.env.DEAR_DIARY_SERVERLESS === "1" || process.env.VERCEL === "1";

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(isServerless ? 1 : 0),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  MONGODB_URI: z.string().default("").refine(
    (value) => value === "" || /^mongodb(?:\+srv)?:\/\//.test(value),
    "Must be a MongoDB connection string",
  ),
  MONGODB_DNS_SERVERS: z.string().default("").refine(
    (value) => value === "" || value.split(",").every((server) => isIP(server.trim()) !== 0),
    "Must contain comma-separated DNS server IP addresses",
  ),
  SESSION_SECRET: z.string().min(32),
  RESEND_API_KEY: z.string().default(""),
  EMAIL_FROM: z.string().default(""),
  CLIENT_URL: z.string().url().refine(
    (value) => /^https?:\/\//.test(value),
    "Must be an HTTP or HTTPS URL",
  ).default(isServerless ? "https://digital-diary-five-sandy.vercel.app" : "http://localhost:5173"),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  const fields = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
  throw new Error(`Invalid environment variables: ${fields.join(", ")}`);
}

const production = isServerless || result.data.NODE_ENV === "production";

if (production && !result.data.MONGODB_URI) {
  throw new Error("MONGODB_URI is required in production");
}

if (production && new URL(result.data.CLIENT_URL).protocol !== "https:") {
  throw new Error("CLIENT_URL must use HTTPS in production");
}

export const env = {
  ...result.data,
  NODE_ENV: production ? "production" as const : result.data.NODE_ENV,
  CLIENT_URL: new URL(result.data.CLIENT_URL).origin,
};
