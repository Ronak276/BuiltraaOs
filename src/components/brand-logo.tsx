type Props = {
  className?: string;
  /** Approx height in px; image keeps aspect ratio */
  height?: number;
};

/**
 * Builtraa wordmark + glyph. Uses the official logo asset from public.
 */
export function BrandLogo({ className = "", height = 32 }: Props) {
  return (
    <img
      src="/builtraa-logo.png"
      onError={(e) => {
        const target = e.currentTarget;
        if (!target.src.includes("builtraa-icon")) {
          target.src = "/builtraa-icon.png";
        }
      }}
      alt="Builtraa — Modern Development"
      style={{ height }}
      className={`w-auto max-w-full select-none object-contain ${className}`}
    />
  );
}

