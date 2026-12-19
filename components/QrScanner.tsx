'use client';
// Camera QR scanner that runs inside the player page, so the scan is credited to
// the team signed in on this phone. Uses the browser's BarcodeDetector when it
// exists and falls back to jsQR everywhere else.
import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import Modal from './Modal.tsx';

export function tokenFromScan(raw: string) {
  const text = raw.trim();
  try {
    const u = new URL(text);
    const clue = u.searchParams.get('clue');
    if (clue) return clue.toUpperCase();
  } catch { /* not a URL */ }
  const m = text.toUpperCase().match(/[A-Z0-9]{6}/);
  return m ? m[0] : null;
}

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };

export default function QrScanner({ onToken, onClose }: { onToken: (token: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const BD = (window as unknown as { BarcodeDetector?: new (o: object) => Detector }).BarcodeDetector;
    const detector = BD ? new BD({ formats: ['qr_code'] }) : null;

    const found = (raw: string) => {
      const token = tokenFromScan(raw);
      if (!token) return false;
      stopped = true;
      navigator.vibrate?.(80);
      onToken(token);
      return true;
    };

    const scan = async () => {
      if (stopped) return;
      const v = video.current;
      if (v && v.readyState >= 2 && v.videoWidth) {
        try {
          if (detector) {
            const codes = await detector.detect(v);
            if (codes[0] && found(codes[0].rawValue)) return;
          } else if (ctx) {
            const scale = Math.min(1, 640 / v.videoWidth);
            canvas.width = Math.round(v.videoWidth * scale); canvas.height = Math.round(v.videoHeight * scale);
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
            if (code && found(code.data)) return;
          }
        } catch { /* keep scanning */ }
      }
      timer = setTimeout(scan, 160);
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setError('This browser can’t open the camera. Type the code printed under the QR instead.'); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        if (video.current) { video.current.srcObject = stream; await video.current.play().catch(() => {}); }
        scan();
      } catch (e) {
        const name = (e as DOMException)?.name;
        setError(name === 'NotAllowedError' ? 'Camera access was blocked. Allow the camera for this site in your browser settings, or type the code printed under the QR.' : 'The camera didn’t start. Type the code printed under the QR instead.');
      }
    })();

    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onToken]);

  return (
    <Modal onClose={onClose} labelledBy="scanTitle" className="scanner">
        <div className="spread"><h2 id="scanTitle">Scan a QR card</h2><button className="btn ghost small" type="button" onClick={onClose}>Close</button></div>
        {!error ? (
          <div className="viewfinder">
            <video ref={video} playsInline muted />
            <span className="reticle" aria-hidden="true" />
          </div>
        ) : <p className="callout alarm small">{error}</p>}
        <p className="small dim">Hold the card steady inside the frame. It scans by itself.</p>
        <form className="row" onSubmit={(e) => { e.preventDefault(); const t = tokenFromScan(manual); if (t) onToken(t); }}>
          <label className="field" style={{ flex: 1 }}>
            <span>Or type the 6-character code under the QR</span>
            <input className="input code-input" maxLength={12} autoComplete="off" autoCapitalize="characters" spellCheck={false} value={manual} onChange={(e) => setManual(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} />
          </label>
          <button className="btn" style={{ alignSelf: 'end' }} disabled={manual.length !== 6}>Recover</button>
        </form>
    </Modal>
  );
}
