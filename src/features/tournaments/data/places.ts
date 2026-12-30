import { api, ApiError } from '../../identity/data/api';

export interface Place { state: string; district: string }
/** GET /public/tournament-places */
export interface PlaceOptions {
  states: string[];
  /** Fixed district lists; a state that isn't here takes a typed district. */
  districts: Record<string, string[]>;
  /** Districts that have public tournaments. */
  places: (Place & { tournaments: number })[];
}

/** Null when the server is older than this feature (it answers 401 or 404 for a public page it doesn't know). */
export async function loadPlaces(): Promise<PlaceOptions | null> {
  try {
    const options = await api<PlaceOptions>('/public/tournament-places');
    return Array.isArray(options?.states) && Array.isArray(options.places) ? options : null;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 404)) return null;
    throw error;
  }
}

export const samePlace = (a: Place, b: Place) => a.state === b.state && a.district.toLowerCase() === b.district.toLowerCase();
export const placeQuery = (place: Place | null) =>
  place ? `&state=${encodeURIComponent(place.state)}&district=${encodeURIComponent(place.district)}` : '';

/** "Polo Ground, Srinagar"; the district isn't repeated when the venue already names it. */
export function venueText({ venue, district }: { venue: string; district?: string | null }) {
  return district && !venue.toLowerCase().includes(district.toLowerCase()) ? `${venue}, ${district}` : venue;
}

const KEY = 'raidzon:explore-district';
export function rememberedPlace(): Place | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Place> | null;
    return typeof saved?.state === 'string' && typeof saved.district === 'string' ? { state: saved.state, district: saved.district } : null;
  } catch {
    return null;
  }
}
export function rememberPlace(place: Place | null) {
  try {
    if (place) localStorage.setItem(KEY, JSON.stringify(place));
    else localStorage.removeItem(KEY);
  } catch { /* private mode: the choice just isn't kept */ }
}
