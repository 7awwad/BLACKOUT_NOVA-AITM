import { ImageResponse } from 'next/og';

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

// The favicon's lit window, at home-screen size.
export default function AppleIcon() {
  const cell = (lit: boolean, key: number) => <div key={key} style={{ width: 28, height: 28, borderRadius: 3, background: lit ? '#f4a62a' : '#2a3a4c' }} />;
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0d141c' }}>
      <div style={{ width: 104, height: 120, borderRadius: 8, background: '#1a2633', display: 'flex', flexWrap: 'wrap', gap: 14, padding: 17, alignContent: 'center' }}>
        {[false, false, false, true].map(cell)}
      </div>
    </div>,
    size,
  );
}
