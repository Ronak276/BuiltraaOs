type Props = {
  className?: string;
  /** Approx height in px; image keeps aspect ratio */
  height?: number;
};

/**
 * Builtra OS wordmark + glyph.
 */
export function BrandLogo({ className = "", height = 32 }: Props) {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <img
        src="/builtraa-icon.png"
        alt="Builtra OS"
        style={{ height, width: height }}
        className="shrink-0 object-contain rounded-lg"
      />
      <div className="flex items-baseline gap-1">
        <span
          style={{ fontSize: Math.round(height * 0.72) }}
          className="font-display font-black tracking-tight text-foreground leading-none"
        >
          Builtra
        </span>
        <span
          style={{ fontSize: Math.round(height * 0.65) }}
          className="font-display font-black tracking-tight text-primary leading-none"
        >
          OS
        </span>
      </div>
    </div>
  );
}

