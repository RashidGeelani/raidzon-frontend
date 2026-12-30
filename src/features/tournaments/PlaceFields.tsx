import { useEffect, useState } from 'react';
import { loadPlaces, samePlace, type Place, type PlaceOptions } from './data/places';

/** The choices, loaded once per screen. Null while loading, when loading failed, and on older servers. */
export function usePlaces(online: boolean) {
  const [options, setOptions] = useState<PlaceOptions | null>(null);
  useEffect(() => {
    if (!online) return;
    let active = true;
    void loadPlaces().then((value) => { if (active) setOptions(value); }).catch(() => undefined);
    return () => { active = false; };
  }, [online]);
  return options;
}

/** Optional State and District fields for the create and edit forms (form fields "state" and "district"). */
export function PlaceFields({ options, state: savedState, district: savedDistrict }: { options: PlaceOptions; state?: string | null; district?: string | null }) {
  const [state, setState] = useState(savedState ?? '');
  const districts = options.districts[state];
  const district = state === savedState ? (savedDistrict ?? '') : '';
  return (
    <>
      <label>
        State (optional)
        <select name="state" value={state} onChange={(event) => setState(event.target.value)}>
          <option value="">Not set</option>
          {options.states.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
      {state && (
        <label>
          District (optional)
          {/* key: changing the state starts the district again */}
          {districts
            ? <select key={state} name="district" defaultValue={district}><option value="">Not set</option>{districts.map((name) => <option key={name}>{name}</option>)}</select>
            : <input key={state} name="district" maxLength={60} defaultValue={district} />}
        </label>
      )}
    </>
  );
}
/** What PlaceFields holds; both always sent, because leaving them out means "keep what is saved". */
export const placeFrom = (data: FormData) => ({ state: String(data.get('state') ?? ''), district: String(data.get('district') ?? '').trim() });

/** Explore's district filter: only places with public tournaments. Hidden when there are none. */
export function DistrictFilter({ options, place, onChange }: { options: PlaceOptions; place: Place | null; onChange: (place: Place | null) => void }) {
  if (!options.places.length) return null;
  const states = [...new Set(options.places.map((item) => item.state))];
  const index = place ? options.places.findIndex((item) => samePlace(item, place)) : -1;
  return (
    <div className="district-filter">
      <label>
        District
        <select value={index < 0 ? '' : String(index)} onChange={(event) => onChange(event.target.value ? options.places[Number(event.target.value)]! : null)}>
          <option value="">All districts</option>
          {states.map((state) => (
            <optgroup key={state} label={state}>
              {options.places.map((item, at) => item.state === state && <option key={at} value={at}>{item.district} ({item.tournaments})</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {place && <button type="button" className="quiet" onClick={() => onChange(null)}>Clear</button>}
    </div>
  );
}
