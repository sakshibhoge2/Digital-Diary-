import argon2 from "argon2";
import { randomBytes } from "node:crypto";
import { User } from "../models/user.model.js";
import type { LoginInput, RegisterInput } from "../validators/auth.validator.js";

const hashOptions = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (password: string) => argon2.hash(password, hashOptions);
export async function verifyPassword(hash: string | undefined, password: string) {
  try { return await argon2.verify(hash ?? await initializeAuth(), password) && !!hash; }
  catch { return false; }
}
let dummyHash: Promise<string> | undefined;

export function initializeAuth(): Promise<string> {
  return dummyHash ??= argon2.hash(randomBytes(32), hashOptions).catch((error: unknown) => {
    dummyHash = undefined;
    throw error;
  });
}

type UserRecord = {
  _id: { toString(): string };
  fullName: string;
  email: string;
  isEmailVerified: boolean;
  accountState?: string;
};

export function safeUser(user: UserRecord) {
  return { id: user._id.toString(), fullName: user.fullName, email: user.email, isEmailVerified: user.isEmailVerified,
    ...(user.accountState === "deleting" ? { accountState: "deleting" as const } : {}) };
}

export async function registerUser(input: RegisterInput) {
  const passwordHash = await argon2.hash(input.password, hashOptions);
  return User.create({
    fullName: input.fullName, email: input.email, passwordHash,
    isEmailVerified: false, lastLoginAt: new Date(),
  });
}

export async function loginUser(input: LoginInput) {
  const user = await User.findOne({ email: input.email }).select("+passwordHash");
  let valid = false;
  try {
    valid = await argon2.verify(user?.passwordHash ?? await initializeAuth(), input.password);
  } catch {
    // A malformed stored hash must produce the same response as an unknown account.
    await argon2.verify(await initializeAuth(), input.password);
  }
  if (!user?.passwordHash || !valid) return null;
  user.lastLoginAt = new Date();
  await user.save();
  return user;
}

export async function findSafeUser(id: string) {
  if (!/^[a-f\d]{24}$/i.test(id)) return null;
  return User.findById(id);
}
