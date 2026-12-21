/** Print dataset counts after strict validation: `pnpm data:check`. */
import { loadDataset } from "../src/server/data/dataset";

const { restaurants, dishes, intents } = loadDataset();
const closed = restaurants.filter((r) => !r.is_open).map((r) => r.id);
console.log(
  JSON.stringify({
    restaurants: restaurants.length,
    dishes: dishes.length,
    intents: intents.length,
    closed,
  }),
);
