import "dotenv/config";
import { isIP } from "node:net";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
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
  CLIENT_URL: z.string().url().refine(
    (value) => /^https?:\/\//.test(value),
    "Must be an HTTP or HTTPS URL",
  ).default("http://localhost:5173"),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  const fields = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
  throw new Error(`Invalid environment variables: ${fields.join(", ")}`);
}

if (result.data.NODE_ENV === "production" && !result.data.MONGODB_URI) {
  throw new Error("MONGODB_URI is required in production");
}

export const env = {
  ...result.data,
  CLIENT_URL: new URL(result.data.CLIENT_URL).origin,
};
