type IconProps = { className?: string };

/** Symbole nur für das Fenster „Wissen“. Die allgemeinen stehen in components/Icons.tsx. */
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

export const PaletteIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="3" y="3" width="8" height="8" rx="2" />
    <rect x="13" y="3" width="8" height="8" rx="2" />
    <rect x="3" y="13" width="8" height="8" rx="2" />
    <rect x="13" y="13" width="8" height="8" rx="2" />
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

export const FachwissenIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M12 6.5C10.4 5.2 8.3 4.6 4 4.5v12.7c4.3.1 6.4.7 8 2 1.6-1.3 3.7-1.9 8-2V4.5c-4.3.1-6.4.7-8 2z" />
    <path d="M12 6.5v12.7" />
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

export const UnknownBotIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="5" y="8" width="14" height="11" rx="3" />
    <path d="M12 8V4.5M9.5 13v1M14.5 13v1" />
  </Glyph>
);
