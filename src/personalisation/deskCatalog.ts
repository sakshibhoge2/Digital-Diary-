export const deskCatalog = [
  { name: 'Original sunlit walnut desk', file: 'desk-background.png', preview: 'desk-sunlit-walnut.webp' },
  { name: 'Rainy window desk', file: 'desk-rainy-window.webp', preview: 'desk-rainy-window.webp' },
  { name: 'Candlelight vintage desk', file: 'desk-candlelight.webp', preview: 'desk-candlelight.webp' },
  { name: 'Dark academia study desk', file: 'desk-dark-academia.webp', preview: 'desk-dark-academia.webp' },
  { name: 'Cozy coffee shop', file: 'desk-coffee-shop.webp', preview: 'desk-coffee-shop.webp' },
  { name: 'Minimal ivory desk', file: 'desk-minimal-ivory.webp', preview: 'desk-minimal-ivory.webp' },
  { name: 'Moonlit midnight desk', file: 'desk-moonlit.webp', preview: 'desk-moonlit.webp' },
  { name: 'Spring floral desk', file: 'desk-spring-floral.webp', preview: 'desk-spring-floral.webp' },
] as const;

export type DeskName = typeof deskCatalog[number]['name'];
