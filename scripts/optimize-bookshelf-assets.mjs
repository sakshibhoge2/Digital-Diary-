import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const dir = fileURLToPath(new URL('../src/assets/images/', import.meta.url));
for (const name of ['bookshelf-background', ...['chestnut', 'emerald', 'burgundy', 'midnight', 'black', 'ivory', 'rose'].map((c) => 'cover-' + c)]) {
  const background = name === 'bookshelf-background';
  await sharp(join(dir, name + '.png'))
    .resize({ width: background ? 1672 : 900, withoutEnlargement: true })
    .webp({ quality: 88, alphaQuality: 100, effort: 5 })
    .toFile(join(dir, name + '.webp'));
}
