import type { Photo as PhotoData } from "@/lib/photos";
import { cn } from "@/lib/utils";
import { CUISINE_TINT, CuisineIcon } from "./cuisine-icons";
import { SteelPlates } from "./steel-plates";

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

/**
 * Shown when no photo fits: never a blank box. The cuisine's icon sits on a
 * plate over the plate pattern, on the cuisine's tint, with the dish name when
 * there is one. Same box as the photo it replaces, so nothing shifts.
 */
export function PhotoPlaceholder({
  cuisine,
  label,
  className,
}: {
  cuisine: string;
  /** The dish or restaurant name, shown small; omit on tiny thumbnails. */
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="img"
      aria-label={`${label ?? cuisine} (no photo)`}
      data-testid="photo-fallback"
      className={cn(
        "relative grid place-items-center overflow-hidden",
        CUISINE_TINT[cuisine] ?? "bg-surface-3",
        className,
      )}
    >
      <SteelPlates fade={false} />
      <div className="relative flex flex-col items-center gap-1.5 px-2 text-center">
        <span className="grid aspect-square w-[min(3.5rem,45%)] min-w-8 place-items-center rounded-full bg-surface-2/85 shadow-[inset_0_0_0_3px_var(--surface-3)]">
          <CuisineIcon cuisine={cuisine} className="size-[55%] text-foreground/75" />
        </span>
        {label && (
          <span className="line-clamp-2 max-w-[12rem] text-xs font-medium text-foreground/80">
            {label}
          </span>
        )}
      </div>
    </div>
  );
}
