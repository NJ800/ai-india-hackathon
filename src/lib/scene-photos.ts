/**
 * Scene photos for empty and error states (redesign v3), from the photo pages
 * the project owner chose. Licence and photographer were read from each page
 * on 24 Dec 2026. Files: public/images/scenes/<id>-{640,1200}.webp, made by
 * `pnpm images:scenes` (resized and re-encoded, metadata stripped).
 */
export interface ScenePhoto {
  id: string;
  alt: string;
  width: number;
  height: number;
  /** Where it appears, for the credits page. */
  shownFor: string;
  title: string;
  author: string;
  source: string;
  download: string;
  licence: "Pexels License" | "Unsplash License";
  licenceUrl: string;
}

const PEXELS = {
  licence: "Pexels License",
  licenceUrl: "https://www.pexels.com/license/",
} as const;

export const SCENES = {
  uttapam: {
    id: "uttapam",
    alt: "Rawa uttapam with coconut chutney and dips",
    width: 1200,
    height: 800,
    shownFor: "No orders yet",
    title: "Authentic Rawa Uttapam with Chutneys in Delhi",
    author: "Neha Srivastava",
    source: "https://www.pexels.com/photo/authentic-rawa-uttapam-with-chutneys-in-delhi-36854500/",
    download: "https://images.pexels.com/photos/36854500/pexels-photo-36854500.jpeg?w=1600",
    ...PEXELS,
  },
  sadya: {
    id: "sadya",
    alt: "A Kerala sadya served on a banana leaf",
    width: 1200,
    height: 800,
    shownFor: "Empty cart",
    title: "Sadya Dish on Banana Leaf",
    author: "Saveurs Secretes",
    source: "https://www.pexels.com/photo/sadya-dish-on-banana-leaf-5410418/",
    download: "https://images.pexels.com/photos/5410418/pexels-photo-5410418.jpeg?w=1600",
    ...PEXELS,
  },
  stall: {
    id: "stall",
    alt: "An Indian street food stall with steaming dishes",
    width: 1200,
    height: 800,
    shownFor: "Page not found",
    title: "Indian Street Food Stall",
    author: "Ravi Kant",
    source: "https://www.pexels.com/photo/indian-street-food-stall-4570082/",
    download: "https://images.pexels.com/photos/4570082/pexels-photo-4570082.jpeg?w=1600",
    ...PEXELS,
  },
} satisfies Record<string, ScenePhoto>;

export type SceneId = keyof typeof SCENES;
export const sceneSrc = (id: SceneId, w: 640 | 1200) => `/images/scenes/${id}-${w}.webp`;
