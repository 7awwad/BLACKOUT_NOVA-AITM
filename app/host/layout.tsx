import type { Metadata } from 'next';
// Game screens are for people at an event, not for search engines.
export const metadata: Metadata = { title: 'Organiser', robots: { index: false, follow: false } };
export default function Layout({ children }: { children: React.ReactNode }) { return children; }
