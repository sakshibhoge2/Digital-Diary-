# Personalisation assets

The default desk uses the existing `src/assets/images/desk-background.png`. The seven alternate photographs are now included in `src/assets/environments/`. The studio loads their full-resolution images on selection. Preview images live in `src/assets/environments/previews/`.

| Filename | Scene |
| --- | --- |
| desk-rainy-window.webp | Rainy window desk |
| desk-candlelight.webp | Candlelight vintage desk |
| desk-dark-academia.webp | Dark academia study desk |
| desk-coffee-shop.webp | Cozy coffee shop |
| desk-minimal-ivory.webp | Minimal ivory desk |
| desk-moonlit.webp | Moonlit midnight desk |
| desk-spring-floral.webp | Spring floral desk |

Alternate photographs use 2560 × 1440 landscape WebP images. The original desk remains a 1672 × 941 PNG. Run `npm run assets:desks` to regenerate the 480 × 270 WebP previews after changing source images, and `npm run test:desks-assets` to check them. Keep the diary area clear and place decorative objects near the edges.

## Optional recordings

No recordings are currently supplied. The app synthesizes short effects and looping sound beds with Web Audio. To replace them, put the following files in `src/assets/audio/` and rebuild. Files load on demand after a user activates audio.

| Effects | Ambiences |
| --- | --- |
| opening-diary.ogg | soft-rainfall.ogg |
| closing-diary.ogg | fireplace.ogg |
| turning-paper.ogg | coffee-shop.ogg |
| pencil-writing.ogg | gentle-forest.ogg |
| fountain-pen-writing.ogg | night-crickets.ogg |
| placing-stickers.ogg | ocean-waves.ogg |

Use Ogg Vorbis, 48 kHz stereo, peak below −1 dBFS, with consistent perceived loudness around −18 LUFS. Effects should be clean isolated recordings of about 0.3–2 seconds with short fades. Ambiences should be 20–60 seconds with seamless loop boundaries and no speech or abrupt events. Use recordings you have permission to distribute.
