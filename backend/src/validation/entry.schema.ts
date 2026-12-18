import { z } from "zod";
import { diaryIdSchema } from "./diary.schema.js";

function encoded(min: number, max: number) {
  return z.string().refine((s) => {
    if (s.length < Math.ceil(min * 4 / 3) || s.length > Math.ceil(max * 4 / 3) || !/^[A-Za-z0-9_-]+$/.test(s)) return false;
    const bytes = Buffer.from(s, "base64url");
    return bytes.length >= min && bytes.length <= max && bytes.toString("base64url") === s;
  });
}
const envelope = { encryptedPayload: encoded(16, 512 * 1024), iv: encoded(12, 12), encryptionVersion: z.literal(1) };
export const entryIdSchema = diaryIdSchema;
const attachmentIds = z.array(entryIdSchema).max(100).refine((ids) => new Set(ids).size === ids.length).optional();
export const createEntrySchema = z.object({ entryId: entryIdSchema, ...envelope, attachmentIds }).strict();
export const updateEntrySchema = z.object({
  ...envelope, attachmentIds, expectedRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER - 1),
}).strict();
export const listEntriesSchema = z.object({
  cursor: z.string().regex(/^[0-9a-f]{24}$/).optional(),
  limit: z.coerce.number().int().min(1).max(20).default(10),
}).strict();
