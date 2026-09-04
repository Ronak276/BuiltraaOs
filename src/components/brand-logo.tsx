import logoAsset from "@/assets/buildos-logo.png.asset.json";

type Props = {
  className?: string;
  /** Approx height in px; image keeps aspect ratio */
  height?: number;
};

/**
 * BuildOS wordmark + glyph. Uses the official logo asset from public.
 */
export function BrandLogo({ className = "", height = 32 }: Props) {
  return (
    <img
      src="/buildos-logo.png"
      onError={(e) => {
        const target = e.currentTarget;
        if (!target.src.includes("Media")) {
          target.src = "/Media (1).jpg";
        } else if (logoAsset?.url && !target.src.includes(logoAsset.url)) {
          target.src = logoAsset.url;
        }
      }}
      alt="BuildOS — Modern Development"
      style={{ height }}
      className={`w-auto max-w-full select-none object-contain ${className}`}
    />
  );
}

