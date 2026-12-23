import type { Photo as PhotoData } from "@/lib/photos";
import { cn } from "@/lib/utils";
import { CUISINE_TINT, CuisineIcon } from "./cuisine-icons";
import { Kolam } from "./kolam";

/**
 * A licensed photo from the manifest. The files are already WebP at 640 and
 * 1200 px, so this is a plain <img> with a srcset instead of next/image (which
 * would re-encode them). Fixed width/height plus the blur placeholder as a
 * background: no layout shift. Lazy unless `eager` (the LCP image).
 */
export function Photo({
  photo,
  sizes,
  eager = false,
  alt,
  className,
  style,
}: {
  photo: PhotoData;
  sizes: string;
  eager?: boolean;
  /** Overrides the manifest alt text; "" marks the photo decorative. */
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- pre-sized WebP with srcset, see above
    <img
      src={photo.srcSmall}
      srcSet={`${photo.srcSmall} 640w, ${photo.src} 1200w`}
      sizes={sizes}
      width={photo.width}
      height={photo.height}
      alt={alt ?? photo.alt}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
      decoding="async"
      className={cn("bg-cover bg-center object-cover", className)}
      style={{ backgroundImage: `url(${photo.blur})`, ...style }}
    />
  );
}

/** Shown when no photo fits (BRIEF §3, step 4): the cuisine's icon on its tint, over a kolam. */
export function PhotoPlaceholder({ cuisine, className }: { cuisine: string; className?: string }) {
  return (
    <div
      role="img"
      aria-label={`${cuisine} (no photo)`}
      className={cn(
        "relative grid place-items-center overflow-hidden",
        CUISINE_TINT[cuisine] ?? "bg-muted",
        className,
      )}
    >
      <Kolam fade={false} />
      <CuisineIcon cuisine={cuisine} className="relative size-12 text-foreground/70" />
    </div>
  );
}
