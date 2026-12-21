/** Opening hours, evaluated in Asia/Kolkata (UTC+05:30, no DST). */

const IST_OFFSET_MIN = 330;
const HOURS = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;

/** Minutes since IST midnight. */
export function istMinuteOfDay(now: Date): number {
  const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  return (utcMin + IST_OFFSET_MIN) % 1440;
}

/**
 * Is "HH:MM-HH:MM" open at `now`? Open at the start minute, closed at the end
 * minute. A slot whose end is earlier than its start crosses midnight
 * (18:00-02:00). Malformed or zero-length slots count as closed.
 */
export function isOpenAt(openHours: string, now: Date): boolean {
  const m = HOURS.exec(openHours);
  if (!m) return false;
  const open = Number(m[1]) * 60 + Number(m[2]);
  const close = Number(m[3]) * 60 + Number(m[4]);
  const t = istMinuteOfDay(now);
  if (open === close) return false;
  return open < close ? t >= open && t < close : t >= open || t < close;
}

/**
 * The dataset's is_open flag is authoritative (false = closed, always).
 * Hours are enforced on top only when ENFORCE_OPEN_HOURS is on (see DECISIONS).
 */
export function restaurantIsOpen(
  r: { isOpen: boolean; openHours: string },
  now: Date,
  enforceHours: boolean,
): boolean {
  if (!r.isOpen) return false;
  return enforceHours ? isOpenAt(r.openHours, now) : true;
}
