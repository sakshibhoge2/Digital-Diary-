import mongoose from "mongoose";
import { User } from "../models/user.model.js";
import { Vault } from "../models/vault.model.js";
import { Diary } from "../models/diary.model.js";
import { Entry } from "../models/entry.model.js";

// Serverless cold starts must not create or alter collections or indexes.
export async function verifyExistingIndexes(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Database unavailable");
  for (const model of [User, Vault, Diary, Entry]) {
    const actual = await db.collection(model.collection.name).listIndexes().toArray();
    for (const [key, options] of model.schema.indexes()) {
      const expectedKey = JSON.stringify(Object.entries(key));
      if (!actual.some((index) => JSON.stringify(Object.entries(index.key)) === expectedKey &&
        (!options.unique || index.unique === true))) {
        throw new Error("Required database index missing");
      }
    }
  }
  const sessions = await db.collection("sessions").listIndexes().toArray();
  if (!sessions.some((index) => index.key.expires === 1 && Object.keys(index.key).length === 1 && index.expireAfterSeconds === 0)) {
    throw new Error("Required session expiry index missing");
  }
}
