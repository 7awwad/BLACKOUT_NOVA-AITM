import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://blackout-round-two.vercel.app';
  return [{ url: `${site}/`, changeFrequency: 'monthly', priority: 1 }];
}
