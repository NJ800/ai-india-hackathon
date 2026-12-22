/** Display helpers shared by every page. Money arrives in rupees from the API. */
import { rupees } from "../api";

export { rupees };

export const DIET_LABEL: Record<string, string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-vegetarian",
};

export const allergenLabel = (a: string) => a.replace("_", " ");

export const ORDER_STATUS_LABEL: Record<string, string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

/** IST clock time, e.g. "14:05". Times are stored in UTC. */
export const istTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

/** IST date + time, e.g. "22 Dec, 14:05". */
export const istDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

export const ACK_LABEL: Record<string, (total: number, budget: number) => string> = {
  over_budget: (total, budget) =>
    `I understand this order (${rupees(total)}) is over my ${rupees(budget)} budget.`,
  high_value: () => "I understand this order is over ₹2,000.",
};
