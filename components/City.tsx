// The landing illustration: an office block at night. Its windows go dark in a
// wave, leaving one lit — the team that's still in the game.
const COLS = 9, ROWS = 11;

function lit(i: number) { return ((i * 37) % 11) > 2; }

export default function City() {
  const windows = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      const survivor = r === 6 && c === 6;
      const on = survivor || lit(i);
      const delay = 1.4 + (COLS - c) * 0.09 + r * 0.035 + ((i * 13) % 7) * 0.02;
      windows.push(
        <rect key={i} x={34 + c * 30} y={70 + r * 34} width={18} height={20} rx={1.5}
          className={survivor ? 'win survivor' : on ? 'win on' : 'win'}
          style={on && !survivor ? { animationDelay: `${delay.toFixed(2)}s` } : undefined} />
      );
    }
  }
  return (
    <svg className="city" viewBox="0 0 340 470" role="img" aria-label="An office block at night whose lights go out, except one window">
      <rect x="18" y="48" width="304" height="422" fill="#141e29" />
      <rect x="18" y="48" width="304" height="8" fill="#1d2a38" />
      <rect x="150" y="12" width="40" height="36" fill="#141e29" />
      <rect x="168" y="0" width="4" height="14" fill="#2a3a4c" />
      <circle cx="170" cy="2" r="3" className="beacon" />
      {windows}
    </svg>
  );
}
