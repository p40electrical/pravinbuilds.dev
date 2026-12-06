const FAVORITES_KEY = "bt_favorite_tools_v1";
const RECENTS_KEY = "bt_recent_tools_v1";

export function getFavorites(): string[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(FAVORITES_KEY) || "[]");
  } catch {
    return [];
  }
}

export function toggleFavorite(slug: string): boolean {
  const current = new Set(getFavorites());
  const nextState = !current.has(slug);
  if (nextState) current.add(slug);
  else current.delete(slug);
  localStorage.setItem(FAVORITES_KEY, JSON.stringify([...current]));
  return nextState;
}

export function recordRecentTool(slug: string): void {
  if (typeof window === "undefined") return;
  try {
    const prev: string[] = JSON.parse(localStorage.getItem(RECENTS_KEY) || "[]");
    const next = [slug, ...prev.filter((s) => s !== slug)].slice(0, 8);
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function getRecentTools(): string[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(RECENTS_KEY) || "[]");
  } catch {
    return [];
  }
}
