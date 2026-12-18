import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createDiarySchema, updateDiarySchema } from '../src/validation/diary.schema.ts';

test('opaque personalised metadata accepts bounded ciphertext and retains revision protection', () => {
  const fields = { encryptedMetadata: randomBytes(120 * 1024).toString('base64url'),
    iv: randomBytes(12).toString('base64url'), encryptionVersion: 1 };
  assert.equal(createDiarySchema.safeParse({ diaryId: '00000000-0000-4000-8000-000000000017', ...fields }).success, true);
  assert.equal(updateDiarySchema.safeParse({ ...fields, expectedRevision: 2 }).success, true);
  assert.equal(updateDiarySchema.safeParse({ ...fields, expectedRevision: 0 }).success, false);
  assert.equal(updateDiarySchema.safeParse({ ...fields, expectedRevision: 1, owner: 'plaintext' }).success, false);
  assert.equal(updateDiarySchema.safeParse({ ...fields, expectedRevision: 1,
    encryptedMetadata: randomBytes(384 * 1024 + 1).toString('base64url') }).success, false);
});
