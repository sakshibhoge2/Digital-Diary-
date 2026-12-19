import { z } from "zod";

export const emailAddress = z.string().trim().toLowerCase().max(254).pipe(z.email());
const password = z.string().min(1).refine((v) => Array.from(v).length >= 15 && Buffer.byteLength(v) <= 1024);
export const newPassword = z.object({ password, confirmPassword: z.string().max(1024) }).strict()
  .refine((v) => v.password === v.confirmPassword);
export const currentPassword = z.object({ currentPassword: z.string().min(1).max(1024) }).strict();
export const preferencesSchema = z.object({
  defaultCover: z.enum(["chestnut", "emerald", "burgundy", "midnight", "black", "ivory", "rose"]),
  defaultFont: z.enum(["Caveat", "Dancing Script", "Kalam", "Patrick Hand", "Great Vibes", "Cormorant Garamond", "Inter"]),
  dateFormat: z.enum(["long", "day-first", "month-first", "iso"]),
  weekStart: z.enum(["monday", "sunday"]),
  sound: z.boolean(), reducedMotion: z.boolean(),
  language: z.enum(["en", "hi"]),
  autoLockMinutes: z.union([z.literal(1), z.literal(5), z.literal(10), z.literal(15), z.literal(30)]),
  lockOnHidden: z.boolean(), hidePreviews: z.boolean(),
}).strict();
export const defaultPreferences = {
  defaultCover: "chestnut", defaultFont: "Caveat", dateFormat: "long", weekStart: "monday",
  sound: false, reducedMotion: false, language: "en", autoLockMinutes: 10, lockOnHidden: false, hidePreviews: true,
} as const;
const encoded = (min: number, max: number) => z.string().refine((s) => {
  if (!/^[A-Za-z0-9_-]+$/.test(s) || s.length > Math.ceil(max * 4 / 3)) return false;
  const b = Buffer.from(s, "base64url");
  return b.length >= min && b.length <= max && b.toString("base64url") === s;
});
export const profileSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  profileCipher: z.object({ version: z.literal(1), iv: encoded(12, 12), ciphertext: encoded(16, 260 * 1024) }).strict().nullable().optional(),
}).strict();
