import { decryptText, encryptText } from '../crypto/encryption';
import { validMetadata, type DiaryMetadata } from './covers';
import { toDiaryPayload, type EncryptedDiary } from '../services/diaryService';

export async function encryptMetadata(key: CryptoKey, accountId: string, id: string, metadata: DiaryMetadata) {
  if (!validMetadata(metadata)) throw new Error('Invalid diary metadata.');
  return toDiaryPayload(await encryptText(key, JSON.stringify(metadata), accountId, id, 'diary-metadata'));
}
export async function decryptMetadata(key: CryptoKey, accountId: string, diary: EncryptedDiary): Promise<DiaryMetadata> {
  const text = await decryptText(key, {
    version: diary.encryptionVersion, iv: diary.iv, ciphertext: diary.encryptedMetadata,
  }, accountId, diary.diaryId, 'diary-metadata');
  const value: unknown = JSON.parse(text);
  if (!validMetadata(value)) throw new Error('Invalid diary metadata.');
  return value;
}
