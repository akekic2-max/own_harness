type IconProps = { className?: string };

function Glyph({ className, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-4 w-4"}
      aria-hidden
    >
      {children}
    </svg>
  );
}

export const OverviewIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 9h18M9 9v11" />
  </Glyph>
);

export const PaletteIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="3" y="3" width="8" height="8" rx="2" />
    <rect x="13" y="3" width="8" height="8" rx="2" />
    <rect x="3" y="13" width="8" height="8" rx="2" />
    <rect x="13" y="13" width="8" height="8" rx="2" />
  </Glyph>
);

export const TypeIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M4 7V5h16v2M12 5v14M9 19h6" />
  </Glyph>
);

export const ToneIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M4 5h16v11H9l-5 4z" />
    <path d="M8 9h8M8 12h5" />
  </Glyph>
);

export const GuidelinesIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="m3 6 1.2 1.2L6.5 4.9M3 12l1.2 1.2 2.3-2.3M3 18l1.2 1.2 2.3-2.3" />
  </Glyph>
);

export const RulesIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M8 6h13M8 12h13M8 18h13" />
    <circle cx="3" cy="6" r="1" />
    <circle cx="3" cy="12" r="1" />
    <circle cx="3" cy="18" r="1" />
  </Glyph>
);

export const DocumentsIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4" />
  </Glyph>
);

export const LearnedIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M9 18h6M10 21h4" />
    <path d="M12 3a6 6 0 0 0-4 10.5c.6.5 1 1.2 1 2V16h6v-.5c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" />
  </Glyph>
);

export const BotsIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="4" y="8" width="16" height="11" rx="3" />
    <path d="M12 4v4M9 13h.01M15 13h.01M9 16h6" />
  </Glyph>
);

export const CircleCheckIcon = (props: IconProps) => (
  <Glyph {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="m8 12 2.8 2.8L16 9.5" />
  </Glyph>
);

export const BanIcon = (props: IconProps) => (
  <Glyph {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="m5.7 5.7 12.6 12.6" />
  </Glyph>
);
