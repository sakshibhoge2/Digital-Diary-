import { z } from "zod";

export const diaryIdSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const encoded = (min: number, max: number) => z.string().refine((s) => {
  if (s.length > Math.ceil(max * 4 / 3) || s.length < Math.ceil(min * 4 / 3) || !/^[A-Za-z0-9_-]+$/.test(s)) return false;
  const bytes = Buffer.from(s, "base64url");
  return bytes.length >= min && bytes.length <= max && bytes.toString("base64url") === s;
});
const encrypted = {
  encryptedMetadata: encoded(16, 384 * 1024),
  iv: encoded(12, 12),
  encryptionVersion: z.literal(1),
};
export const createDiarySchema = z.object({ diaryId: diaryIdSchema, ...encrypted }).strict();
export const updateDiarySchema = z.object({
  ...encrypted, expectedRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER - 1),
}).strict();
export const listDiariesSchema = z.object({
  cursor: z.string().regex(/^[0-9a-f]{24}$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();
