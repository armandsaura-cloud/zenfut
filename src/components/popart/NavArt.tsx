/** Drawn artwork for the sections the game has no icon for: Objetivos (a target with a dart) and Configuración (a gear). */

/** Gear outline: `teeth` trapezoid teeth between the root and tip radii, centred on (cx, cy). Built once at load. */
function gearPath(cx: number, cy: number, tip: number, root: number, teeth: number): string {
  const step = (Math.PI * 2) / teeth;
  const at = (r: number, a: number) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  const points = Array.from({ length: teeth }, (_, i) => {
    const a = i * step;
    return [at(root, a - step * 0.3), at(tip, a - step * 0.16), at(tip, a + step * 0.16), at(root, a + step * 0.3)];
  }).flat();
  return `M${points.join('L')}Z`;
}

const GEAR = gearPath(20, 19, 16.6, 12.4, 8);

/** Gold gear (dark gap, bright hub) that clicks one tooth round; 8-fold symmetric, so the loop has no visible jump. */
export function GearArt() {
  return (
    <svg className="pa-art pa-art-svg" viewBox="0 0 40 40" focusable="false">
      <defs>
        <linearGradient id="pa-gear-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fbe3a0" />
          <stop offset="0.55" stopColor="#e3b04b" />
          <stop offset="1" stopColor="#a8761f" />
        </linearGradient>
        <radialGradient id="pa-gear-hub" cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#fff6d8" />
          <stop offset="1" stopColor="#f2c25a" />
        </radialGradient>
      </defs>
      <ellipse cx="20" cy="36.5" rx="12" ry="2" fill="#000" opacity="0.35" />
      <g className="pa-gear">
        <path d={GEAR} fill="url(#pa-gear-gold)" />
        <circle cx="20" cy="19" r="7.6" fill="#1b1813" />
        <circle cx="20" cy="19" r="4.9" fill="url(#pa-gear-hub)" />
        <circle cx="20" cy="19" r="1.9" fill="#1b1813" />
      </g>
      <ellipse cx="13.5" cy="9.6" rx="6" ry="2.4" fill="#fff" opacity="0.28" transform="rotate(-38 13.5 9.6)" />
    </svg>
  );
}

/** Target (gold rings, dark gaps, bright bullseye) and a dart that lands in the centre. */
export function TargetArt() {
  return (
    <svg className="pa-art pa-art-svg" viewBox="0 0 40 40" focusable="false">
      <defs>
        <linearGradient id="pa-tgt-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fbe3a0" />
          <stop offset="0.55" stopColor="#e3b04b" />
          <stop offset="1" stopColor="#a8761f" />
        </linearGradient>
        <radialGradient id="pa-tgt-eye" cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#fff6d8" />
          <stop offset="1" stopColor="#f2c25a" />
        </radialGradient>
      </defs>
      <ellipse cx="20" cy="36.5" rx="12" ry="2" fill="#000" opacity="0.35" />
      <circle cx="20" cy="19" r="16.5" fill="url(#pa-tgt-gold)" />
      <circle cx="20" cy="19" r="12" fill="#1b1813" />
      <circle cx="20" cy="19" r="8.4" fill="url(#pa-tgt-gold)" />
      <circle cx="20" cy="19" r="4.9" fill="#1b1813" />
      <circle cx="20" cy="19" r="2.7" fill="url(#pa-tgt-eye)" />
      <ellipse cx="13.5" cy="9.6" rx="6" ry="2.4" fill="#fff" opacity="0.28" transform="rotate(-38 13.5 9.6)" />
      <circle className="pa-tgt-ring" cx="20" cy="19" r="3" fill="none" stroke="#fff3c9" strokeWidth="1.4" />
      <g className="pa-tgt-dart">
        <path d="M20.6 18.4L33 6" stroke="#f4efe2" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M31.6 5.6l4.6-1.2-1.2 4.6zM29.3 7.9l3.4-2.5-.9-1.4z" fill="#e3b04b" />
        <path d="M33.4 3.6l3.2 3.2-2.4 2.4-2.9-0.7z" fill="#f6d58a" />
        <circle cx="20" cy="19" r="1.3" fill="#c9372c" />
      </g>
    </svg>
  );
}
