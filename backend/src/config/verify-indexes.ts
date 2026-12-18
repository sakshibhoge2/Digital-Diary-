import mongoose from "mongoose";
import { User } from "../models/user.model.js";
import { Vault } from "../models/vault.model.js";
import { Diary } from "../models/diary.model.js";
import { Entry } from "../models/entry.model.js";

export class DatabaseIndexError extends Error {
  readonly code = "DATABASE_INDEX_MISSING";
  constructor() { super("A required database index is missing."); }
}

async function listIndexes(name: string) {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Database unavailable");
  try { return await db.collection(name).listIndexes().toArray(); }
  catch (error) {
    if (error instanceof Error && "code" in error && error.code === 26) throw new DatabaseIndexError();
    throw error;
  }
}

// Serverless cold starts must not create or alter collections or indexes.
export async function verifyExistingIndexes(): Promise<void> {
  for (const model of [User, Vault, Diary, Entry]) {
    const actual = await listIndexes(model.collection.name);
    for (const [key, options] of model.schema.indexes()) {
      const expectedKey = JSON.stringify(Object.entries(key));
      if (!actual.some((index) => JSON.stringify(Object.entries(index.key)) === expectedKey &&
        (!options.unique || index.unique === true))) {
        throw new DatabaseIndexError();
      }
    }
  }
  const sessions = await listIndexes("sessions");
  if (!sessions.some((index) => index.key.expires === 1 && Object.keys(index.key).length === 1 && index.expireAfterSeconds === 0)) {
    throw new DatabaseIndexError();
  }
}
