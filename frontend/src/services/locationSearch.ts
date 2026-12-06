export type PlaceSuggestion = {
  id: string;
  name: string;
  address: string;
  label: string;
  latitude: number;
  longitude: number;
  category?: string;
};

type PhotonFeature = {
  properties?: {
    osm_id?: number | string;
    osm_type?: string;
    name?: string;
    housenumber?: string;
    street?: string;
    locality?: string;
    district?: string;
    city?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
    type?: string;
  };
  geometry?: { coordinates?: [number, number] };
};

const AMHERST = { lat: 42.3732, lon: -72.5199 };

function mapFeature(feature: PhotonFeature, index: number): PlaceSuggestion | null {
  const properties = feature.properties;
  const coordinates = feature.geometry?.coordinates;
  if (!properties || !coordinates || coordinates.length < 2) return null;
  const [longitude, latitude] = coordinates;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const locality = properties.locality || properties.district || properties.city || properties.county;
  const street = [properties.housenumber, properties.street].filter(Boolean).join(' ');
  const address = [street, locality, properties.state, properties.postcode, properties.country]
    .filter(Boolean).join(', ');
  const name = properties.name || street || locality || 'Selected place';
  return {
    id: `${properties.osm_type ?? 'place'}-${properties.osm_id ?? index}-${latitude}-${longitude}`,
    name,
    address,
    label: address && address.toLowerCase() !== name.toLowerCase() ? `${name} — ${address}` : name,
    latitude,
    longitude,
    category: properties.type,
  };
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];
  const params = new URLSearchParams({
    q: trimmed,
    lat: String(AMHERST.lat),
    lon: String(AMHERST.lon),
    zoom: '12',
    limit: '5',
  });
  const response = await fetch(`https://photon.komoot.io/api/?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('Place search is temporarily unavailable. You can still enter a location manually.');
  const result = await response.json() as { features?: PhotonFeature[] };
  return (result.features ?? []).map(mapFeature).filter((place): place is PlaceSuggestion => Boolean(place)).slice(0, 5);
}
