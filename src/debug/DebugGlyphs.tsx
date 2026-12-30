import type { PrismFacing, VerticalPrismTilt } from '../core/types';

export function PrismGlyph({ facing }: { facing: PrismFacing }) {
  // Opening sides: 0=NE, 1=ES, 2=SW, 3=WN; diagonal mirror reflects between those two edges
  const backplatePaths: Record<PrismFacing, string> = {
    0: 'M 6 6 L 6 34 L 34 34',
    1: 'M 6 34 L 6 6 L 34 6',
    2: 'M 6 6 L 34 6 L 34 34',
    3: 'M 34 6 L 34 34 L 6 34',
  };
  const mirrorLines: Record<PrismFacing, [number, number, number, number]> = {
    0: [8, 8, 32, 32],
    1: [32, 8, 8, 32],
    2: [8, 8, 32, 32],
    3: [32, 8, 8, 32],
  };
  const [x1, y1, x2, y2] = mirrorLines[facing];

  return (
    <svg viewBox="0 0 40 40" className="h-7 w-7" aria-hidden="true">
      <circle cx="20" cy="20" r="15" fill="#C5A059" fillOpacity="0.32" />
      <path
        d={backplatePaths[facing]}
        fill="none"
        stroke="#4A4238"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="#7FE7DC"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="#FFFFFF"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * 4-facing T-splitter SVG glyph (0: N, 1: E, 2: S, 3: W main opening).
 */
export function SplitterGlyph({ facing }: { facing: PrismFacing }) {
  const rotationDeg = facing * 90;
  return (
    <svg viewBox="0 0 40 40" className="h-7 w-7" aria-hidden="true">
      <g transform={`rotate(${rotationDeg} 20 20)`}>
        <circle cx="20" cy="20" r="15" fill="#C5A059" fillOpacity="0.36" />
        {/* Dark backplate on S */}
        <line x1="8" y1="31" x2="32" y2="31" stroke="#4A4238" strokeWidth="5" strokeLinecap="round" />
        {/* Dual-45deg ice-cyan wedge pointing N */}
        <polygon points="20,8 31,27 9,27" fill="#6CE5E8" stroke="#1E9BA3" strokeWidth="2" />
        {/* Center ridge highlight */}
        <line x1="20" y1="10" x2="20" y2="25" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/**
 * 4-facing Vertical Prism SVG glyph (0: N, 1: E, 2: S, 3: W horizontal aperture; up=↑ / down=↓).
 */
export function VerticalPrismGlyph({
  facing,
  tilt,
}: {
  facing: PrismFacing;
  tilt: VerticalPrismTilt;
}) {
  const rotationDeg = facing * 90;
  const isUp = tilt === 'up';
  return (
    <svg viewBox="0 0 40 40" className="h-7 w-7" aria-hidden="true">
      <g transform={`rotate(${rotationDeg} 20 20)`}>
        <circle
          cx="20"
          cy="20"
          r="15"
          fill={isUp ? '#C5A059' : '#3B2D25'}
          fillOpacity={isUp ? '0.4' : '0.82'}
          stroke={isUp ? '#35312E' : '#D8A84E'}
          strokeWidth="2.5"
        />
        {/* Open horizontal aperture notch toward N (-Y in SVG) */}
        <polygon points="20,4 27,13 13,13" fill={isUp ? '#7CEAD0' : '#FFE18C'} />
      </g>
      <text
        x="20"
        y="26"
        textAnchor="middle"
        fontSize="14"
        fontWeight="bold"
        fill={isUp ? '#116E63' : '#FFE49E'}
      >
        {isUp ? '↑' : '↓'}
      </text>
    </svg>
  );
}

/**
 * Pushable double-sided 45-degree Mirror Block glyph (mirrorSlash '/' SW-NE, mirrorBackslash '\' NW-SE).
 */
export function MirrorBlockGlyph({ kind }: { kind: 'mirrorSlash' | 'mirrorBackslash' }) {
  const [x1, y1, x2, y2] = kind === 'mirrorSlash' ? [8, 32, 32, 8] : [8, 8, 32, 32];
  return (
    <svg viewBox="0 0 40 40" className="h-8 w-8" aria-hidden="true">
      <rect
        x="4"
        y="4"
        width="32"
        height="32"
        rx="5"
        fill="#E5ECE3"
        stroke="#8C6F3E"
        strokeWidth="3"
      />
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="#1FA8B8"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="#E6FFFF"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
