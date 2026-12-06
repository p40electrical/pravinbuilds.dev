const IST_START_MINUTES = 9 * 60;
const IST_END_MINUTES = 21 * 60;
const IST_OFFSET = "+05:30";

function stableSlot(key: string) {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % (IST_END_MINUTES - IST_START_MINUTES);
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function dayMinutes(date: Date, key: string) {
  return IST_START_MINUTES + stableSlot(`${date.toISOString().slice(0, 10)}:${key}`);
}

/** Full ISO timestamp with a stable, in-day IST time for machine-readable dates. */
export function publishTimestamp(date: Date, key: string): string {
  const minutes = dayMinutes(date, key);
  return `${date.toISOString().slice(0, 10)}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:00${IST_OFFSET}`;
}

/** Short clock label so a displayed time never repeats across every post. */
export function publishTimeLabel(date: Date, key: string): string {
  const minutes = dayMinutes(date, key);
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)} IST`;
}
