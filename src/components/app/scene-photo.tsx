import { cn } from "@/lib/utils";
import { SCENES, sceneSrc, type SceneId } from "@/lib/scene-photos";

/** One of the scene photos (src/lib/scene-photos.ts), 3:2, credited on /credits. */
export function ScenePhoto({
  id,
  sizes,
  eager = false,
  className,
}: {
  id: SceneId;
  sizes: string;
  eager?: boolean;
  className?: string;
}) {
  const s = SCENES[id];
  return (
    // eslint-disable-next-line @next/next/no-img-element -- pre-sized WebP with srcset
    <img
      src={sceneSrc(id, 640)}
      srcSet={`${sceneSrc(id, 640)} 640w, ${sceneSrc(id, 1200)} 1200w`}
      sizes={sizes}
      width={s.width}
      height={s.height}
      alt={s.alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={cn("aspect-[3/2] object-cover", className)}
    />
  );
}
