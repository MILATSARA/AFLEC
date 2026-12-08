export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="AFLEC">
      <path d="M20 104 L60 14 L100 104" fill="none" stroke="#14302A" strokeWidth="10.5" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="44" y="85" width="7" height="13" rx="2" fill="#5BAA4B" />
      <rect x="56" y="76" width="7" height="22" rx="2" fill="#2A9D8F" />
      <rect x="68" y="67" width="7" height="31" rx="2" fill="#D9A441" />
    </svg>
  );
}

export function Logo({ size = 36 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark size={size} />
      <span className="font-display text-xl font-bold text-ink" style={{ letterSpacing: "0.05em" }}>
        AFLEC
      </span>
    </span>
  );
}
