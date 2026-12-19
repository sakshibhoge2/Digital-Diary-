import mongoose from "mongoose";
import { User } from "../models/user.model.js";
import { Diary } from "../models/diary.model.js";
import { Entry } from "../models/entry.model.js";
import { Attachment } from "../models/attachment.model.js";
import { Vault } from "../models/vault.model.js";
import { DATABASE_NAME } from "../config/database.js";

export async function deleteAccountData(userId: string): Promise<"busy" | "deleted"> {
  // This durable marker prevents new writes. A failed sweep can be retried
  // after signing in again. Every deletion is scoped to this exact owner.
  const marked = await User.updateOne({ _id: userId }, { $set: { accountState: "deleting" } });
  if (!marked.matchedCount) throw new Error("Account unavailable.");
  if (await User.exists({ _id: userId, writeLeases: { $elemMatch: { expiresAt: { $gt: new Date() } } } })) return "busy";
  await Entry.deleteMany({ ownerId: userId });
  await Attachment.deleteMany({ ownerId: userId });
  await Diary.deleteMany({ ownerId: userId });
  await Vault.deleteMany({ userId });
  // connect-mongo stores the serialized session. Parse and match the auth
  // owner before deleting, leaving anonymous sessions and rate counters alone.
  const sessions = mongoose.connection.getClient().db(DATABASE_NAME).collection("sessions");
  const cursor = sessions.find({ session: { $regex: userId } }, { projection: { session: 1 } });
  for await (const row of cursor) {
    let data: { auth?: { userId?: string } } | undefined;
    try { data = JSON.parse(String(row.session)); } catch { continue; }
    if (data?.auth?.userId === userId) await sessions.deleteOne({ _id: row._id });
  }
  // Tokens, profile ciphertext, session registry and preferences live on User.
  await User.deleteOne({ _id: userId, accountState: "deleting" });
  return "deleted";
}
