/** The console's one icon set: 16 px, 1.5 px strokes in the current colour. Always beside words, never alone. */

export type GlyphName = 'cloud' | 'chip' | 'check' | 'stop' | 'external' | 'copy' | 'warning' | 'play' | 'chevron';

const PATHS: Record<GlyphName, React.ReactNode> = {
  cloud: <path d="M4.6 12.5h7a2.9 2.9 0 0 0 .5-5.76 4.1 4.1 0 0 0-7.9-.9A3.35 3.35 0 0 0 4.6 12.5Z" />,
  chip: (
    <>
      <rect x="4.25" y="4.25" width="7.5" height="7.5" rx="1" />
      <path d="M6.5 1.75v2.5M9.5 1.75v2.5M6.5 11.75v2.5M9.5 11.75v2.5M1.75 6.5h2.5M1.75 9.5h2.5M11.75 6.5h2.5M11.75 9.5h2.5" />
    </>
  ),
  check: <path d="m3 8.4 3.2 3.2L13 4.6" />,
  stop: (
    <>
      <circle cx="8" cy="8" r="5.75" />
      <path d="m4 12 8-8" />
    </>
  ),
  external: <path d="M6.5 3.5h-3v9h9v-3M9 2.75h4.25V7M13 3 7.5 8.5" />,
  copy: (
    <>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1" />
      <path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
    </>
  ),
  warning: (
    <>
      <path d="M8 2.25 14.25 13H1.75L8 2.25Z" />
      <path d="M8 6.5v3M8 11.1v.15" />
    </>
  ),
  play: <path d="M5 3.25v9.5L12.75 8 5 3.25Z" />,
  chevron: <path d="m6 3.5 4.5 4.5L6 12.5" />,
};

export function Glyph({ name, size = 16 }: { name: GlyphName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={{ flex: 'none' }}
    >
      {PATHS[name]}
    </svg>
  );
}
