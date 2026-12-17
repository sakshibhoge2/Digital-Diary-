import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
    passwordHash: { type: String, required: true, select: false },
    isEmailVerified: { type: Boolean, default: false, required: true },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true, autoIndex: false, autoCreate: false },
);

export const User = mongoose.model("User", userSchema, "Humans");

export async function ensureUserIndexes(): Promise<void> {
  await User.createIndexes();
}
