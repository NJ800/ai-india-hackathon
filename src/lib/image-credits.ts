/**
 * Photos used in the UI. All from Wikimedia Commons under CC BY or CC BY-SA,
 * which require attribution: shown on /credits and in docs/IMAGE_CREDITS.md.
 * Files are re-encoded (resized, metadata stripped), not otherwise altered.
 */
export interface ImageCredit {
  slug: string;
  title: string;
  author: string;
  licence: string;
  licenceUrl: string;
  source: string;
}

export const IMAGE_CREDITS: ImageCredit[] = [
  {
    slug: "south-indian",
    title: "Dosa and ghee",
    author: "Charles Haynes",
    licence: "CC BY-SA 2.0",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/2.0",
    source: "https://commons.wikimedia.org/wiki/File:Dosa_and_ghee.jpg",
  },
  {
    slug: "north-indian",
    title: "Paneer Butter Masala & Naan",
    author: "Jyothis Thaliath",
    licence: "CC BY-SA 4.0",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0",
    source: "https://commons.wikimedia.org/wiki/File:Paneer_Butter_Masala_%26_Naan.jpg",
  },
  {
    slug: "biryani",
    title: "Shrimp Biriyani",
    author: "Jyothis",
    licence: "CC BY-SA 3.0",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/3.0",
    source: "https://commons.wikimedia.org/wiki/File:Shrimp_Biriyani.JPG",
  },
  {
    slug: "chinese",
    title: "Vegetable Chow Mein in Shillong",
    author: "ANKAN",
    licence: "CC BY-SA 4.0",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0",
    source: "https://commons.wikimedia.org/wiki/File:Vegetable_Chow_Mein_in_Shillong.jpg",
  },
  {
    slug: "street-food",
    title: "Pani puri Gol Gappa, Foods of India",
    author: "Apoorva Jinka",
    licence: "CC BY 2.0",
    licenceUrl: "https://creativecommons.org/licenses/by/2.0",
    source: "https://commons.wikimedia.org/wiki/File:Pani_puri_Gol_Gappa,_Foods_of_India.jpg",
  },
  {
    slug: "seafood",
    title: "Fish curry Sari Ratu",
    author: "Graham Hills from Singapore, Singapore",
    licence: "CC BY 2.0",
    licenceUrl: "https://creativecommons.org/licenses/by/2.0",
    source: "https://commons.wikimedia.org/wiki/File:Fish_curry_Sari_Ratu.jpg",
  },
  {
    slug: "healthy",
    title: "Salad (4447935276)",
    author: "Katrin Gilger",
    licence: "CC BY-SA 2.0",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/2.0",
    source: "https://commons.wikimedia.org/wiki/File:Salad_(4447935276).jpg",
  },
  {
    slug: "desserts",
    title: "Gulab jamun (Lav)",
    author: "Tamorlan",
    licence: "CC BY-SA 3.0",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/3.0",
    source: "https://commons.wikimedia.org/wiki/File:Gulab_jamun_(Lav).JPG",
  },
  {
    slug: "login",
    title: "'5' A vegetarian thali, traditional style of serving a meal in India",
    author: "Ankur P",
    licence: "CC BY-SA 2.0",
    licenceUrl: "https://creativecommons.org/licenses/by-sa/2.0",
    source:
      "https://commons.wikimedia.org/wiki/File:%275%27_A_vegetarian_thali,_traditional_style_of_serving_a_meal_in_India.jpg",
  },
];
