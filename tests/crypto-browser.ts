import { createVault, recoverVault, rotateRecoveryKey, unlockVault } from '../src/crypto/keyManagement';
import { decryptText, encryptText } from '../src/crypto/encryption';
import { fromBase64Url, toBase64Url } from '../src/crypto/encoding';

const results = document.getElementById('results')!;
let failed = false;
async function check(label: string, operation: () => Promise<void>) {
  const item = document.createElement('li');
  try { await operation(); item.textContent = 'PASS — ' + label; }
  catch { failed = true; item.textContent = 'FAIL — ' + label; }
  results.append(item);
}
async function rejects(operation: () => Promise<unknown>) {
  try { await operation(); } catch { return; }
  throw new Error('Expected rejection.');
}
async function run() {
  const testPhrase1 = crypto.randomUUID() + crypto.randomUUID();
const testPhrase2 = crypto.randomUUID() + crypto.randomUUID();
const account = 'synthetic-account';
  const phrase = crypto.randomUUID() + crypto.randomUUID();
  const vault = await createVault(account, phrase);
  await check('Real worker and non-extractable AES key', async () => {
    if (vault.key.extractable) throw new Error();
    await unlockVault(account, vault.envelope, phrase);
  });
  const entry = await encryptText(vault.key, 'synthetic entry', account, 'record-1', 'diary-entry');
  await check('Round-trip and fresh IVs', async () => {
    const other = await encryptText(vault.key, 'synthetic entry', account, 'record-1', 'diary-entry');
    if (other.iv === entry.iv || await decryptText(vault.key, entry, account, 'record-1', 'diary-entry') !== 'synthetic entry') throw new Error();
  });
  await check('Incorrect passphrase and record substitution rejected', async () => {
    await rejects(() => unlockVault(account, vault.envelope, testPhrase1));
    await rejects(() => decryptText(vault.key, entry, account, 'record-2', 'diary-entry'));
    await rejects(() => decryptText(vault.key, entry, 'other-account', 'record-1', 'diary-entry'));
  });
  await check('Modified ciphertext and authentication tags rejected', async () => {
    for (const index of [0, -1]) {
      const bytes = fromBase64Url(entry.ciphertext);
      bytes[index < 0 ? bytes.length - 1 : index] ^= 1;
      await rejects(() => decryptText(vault.key, { ...entry, ciphertext: toBase64Url(bytes) }, account, 'record-1', 'diary-entry'));
    }
  });
  await check('Recovery, passphrase change and rotation preserve content', async () => {
    await rejects(() => recoverVault(account, vault.envelope, 'invalid', phrase));
    const recovered = await recoverVault(account, vault.envelope, vault.recoveryKey, testPhrase2);
    const rotated = await rotateRecoveryKey(account, recovered.envelope, vault.recoveryKey);
    const key = await unlockVault(account, rotated.envelope, testPhrase2);
    if (await decryptText(key, entry, account, 'record-1', 'diary-entry') !== 'synthetic entry') throw new Error();
    await rejects(() => rotateRecoveryKey(account, rotated.envelope, vault.recoveryKey));
  });
}
run().catch(() => { failed = true; }).finally(() => {
  const summary = document.createElement('p');
  summary.textContent = failed ? 'Browser tests failed.' : 'All browser cryptography tests passed.';
  document.body.append(summary);
});
