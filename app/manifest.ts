import type { MetadataRoute } from 'next';

// Lets players add BLACKOUT to their home screen and reopen it in one tap during an event.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'BLACKOUT', short_name: 'BLACKOUT', description: 'Live team game for college events.',
    start_url: '/play', display: 'standalone', background_color: '#0d141c', theme_color: '#0d141c',
    icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }, { src: '/apple-icon', sizes: '180x180', type: 'image/png' }],
  };
}
