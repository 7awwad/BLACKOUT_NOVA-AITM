import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

export const alt = 'BLACKOUT: lights out, first call wins. A live team game for college events.';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// Share card for WhatsApp, Instagram and LinkedIn: the office block with one window still lit.
export default async function OpengraphImage() {
  const display = await readFile(join(process.cwd(), 'app/fonts/big-shoulders-display-latin-900-normal.woff'));
  const windows = Array.from({ length: 32 }, (_, i) => i === 21);
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', background: '#0d141c', padding: '70px 80px', color: '#f2ede4' }}>
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1 }}>
        <div style={{ fontSize: 40, fontFamily: 'Display', letterSpacing: 4, color: '#f4a62a' }}>BLACKOUT</div>
        <div style={{ fontSize: 120, fontFamily: 'Display', lineHeight: 0.95, marginTop: 22 }}>LIGHTS OUT.</div>
        <div style={{ fontSize: 120, fontFamily: 'Display', lineHeight: 0.95 }}>FIRST CALL WINS.</div>
        <div style={{ fontSize: 30, marginTop: 34, color: '#9aa6b2', maxWidth: 620 }}>Mini games, a power cut, a QR hunt across campus and one winning phone call.</div>
      </div>
      <div style={{ width: 296, height: 470, alignSelf: 'center', background: '#1a2633', borderRadius: 10, display: 'flex', flexWrap: 'wrap', gap: 14, padding: 26, alignContent: 'flex-start' }}>
        {windows.map((lit, i) => <div key={i} style={{ width: 47, height: 38, borderRadius: 3, background: lit ? '#f4a62a' : '#24364a', boxShadow: lit ? '0 0 30px #f4a62a' : 'none' }} />)}
      </div>
    </div>,
    { ...size, fonts: [{ name: 'Display', data: display, weight: 900, style: 'normal' }] },
  );
}
