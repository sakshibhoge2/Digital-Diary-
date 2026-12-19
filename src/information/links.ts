export const informationLinks = [
  { path: '/privacy', title: 'Privacy' },
  { path: '/terms', title: 'Terms' },
  { path: '/help', title: 'Help' },
  { path: '/about', title: 'About' },
] as const;
export type InformationPath = typeof informationLinks[number]['path'];
