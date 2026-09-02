import logoAsset from "@/assets/buildos-logo.png.asset.json";

type Props = {
  className?: string;
  /** Approx height in px; image keeps aspect ratio */
  height?: number;
};

/**
 * BuildOS wordmark + glyph. Uses the official logo asset.
 */
export function BrandLogo({ className = "", height = 32 }: Props) {
  return (
    <img
      src={logoAsset.url}
      alt="BuildOS — Modern Development"
      style={{ height }}
      className={`w-auto select-none ${className}`}
    />
  );
}
