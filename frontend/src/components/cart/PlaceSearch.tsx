import { useEffect, useRef, useState } from 'react';
import { searchPlaces, type PlaceSuggestion } from '../../services/locationSearch';

type PlaceSearchProps = {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  onValueChange: (value: string) => void;
  onSelect: (place: PlaceSuggestion) => void;
  disabled?: boolean;
};

export function PlaceSearch({ id, label, value, placeholder, onValueChange, onSelect, disabled }: PlaceSearchProps) {
  const [places, setPlaces] = useState<PlaceSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const skipNextSearch = useRef(false);

  useEffect(() => {
    const query = value.trim();
    if (skipNextSearch.current) {
      skipNextSearch.current = false;
      return;
    }
    if (query.length < 3) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchPlaces(query, controller.signal)
        .then((results) => setPlaces(results))
        .catch((cause: unknown) => {
          if (!controller.signal.aborted) {
            setPlaces([]);
            setError(cause instanceof Error ? cause.message : 'Place search failed. You can enter the location manually.');
          }
        })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 450);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [value]);

  return <div className="place-search">
    <label htmlFor={id}>{label}</label>
    <input id={id} value={value} placeholder={placeholder} maxLength={255} disabled={disabled}
      autoComplete="off" onChange={(event) => {
        skipNextSearch.current = false;
        setError('');
        if (event.target.value.trim().length < 3) { setPlaces([]); setLoading(false); }
        else setLoading(true);
        onValueChange(event.target.value);
      }} />
    {loading && <p className="place-search-status" role="status">Searching nearby and beyond…</p>}
    {error && <p className="place-search-error" role="status">{error}</p>}
    {places.length > 0 && <div className="place-search-results" role="listbox" aria-label={`${label} suggestions`}>
      {places.map((place) => <button type="button" role="option" aria-selected="false" key={place.id}
        onClick={() => { skipNextSearch.current = true; onSelect(place); setPlaces([]); setLoading(false); setError(''); }}>
        <strong>{place.name}</strong>{place.address && <span>{place.address}</span>}
      </button>)}
    </div>}
    <p className="place-search-attribution">Location suggestions by <a href="https://photon.komoot.io/" target="_blank" rel="noreferrer">Photon</a> · OpenStreetMap contributors. You can also enter a location manually.</p>
  </div>;
}
