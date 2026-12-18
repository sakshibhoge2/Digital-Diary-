import { mkdir, writeFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StampArtwork } from '../src/memories/StampArtwork.tsx';
import { moods, weather } from '../src/memories/memory.types.ts';

const folder = new URL('../src/assets/memories/', import.meta.url);
await mkdir(folder, { recursive: true });
for (const [kind, values] of [['mood', moods], ['weather', weather]]) {
  for (const value of values) {
    const svg = renderToStaticMarkup(createElement(StampArtwork, { [kind]: value }));
    await writeFile(new URL(kind + '-' + value + '.svg', folder), svg);
  }
}
