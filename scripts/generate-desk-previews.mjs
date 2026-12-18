import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { deskCatalog } from '../src/personalisation/deskCatalog.ts';

const root = new URL('../', import.meta.url);
const check = process.argv.includes('--check');
const previewDir = new URL('src/assets/environments/previews/', root);
const prepared = [];

for (const [index, desk] of deskCatalog.entries()) {
  const source = new URL(index === 0 ? 'src/assets/images/desk-background.png' : 'src/assets/environments/' + desk.file, root);
  const metadata = await sharp(fileURLToPath(source)).metadata();
  if (index > 0 && (metadata.format !== 'webp' || metadata.width !== 2560 || metadata.height !== 1440 ||
    (metadata.orientation && metadata.orientation !== 1) || (metadata.pages && metadata.pages !== 1))) {
    throw new Error(desk.file + ' must be a single, upright 2560 × 1440 WebP image.');
  }
  const preview = await sharp(fileURLToPath(source)).rotate().toColourspace('srgb')
    .resize(480, 270, { fit: 'cover', position: 'centre' }).webp({ quality: 80, effort: 5 }).toBuffer();
  prepared.push({ desk, preview });
  console.info(desk.file + ' ' + metadata.width + '×' + metadata.height + ' → ' + desk.preview);
}

if (!check) await mkdir(previewDir, { recursive: true });
for (const { desk, preview } of prepared) {
  const target = new URL(desk.preview, previewDir);
  if (check) {
    const existing = await readFile(target).catch(() => null);
    if (!existing?.equals(preview)) throw new Error('Regenerate preview for ' + desk.file + '.');
  } else await writeFile(target, preview);
}
