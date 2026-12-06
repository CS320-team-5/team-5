import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { DashboardContent, type BrowseFilters } from '../components/dashboard/DashboardContent';
import { discoverCarts, type CartDiscoveryQuery, type CartDiscoveryRecord } from '../services/cartDiscovery';
import type { CartParticipant } from '../services/cart';
import type { CartDetails } from '../types/cart';

const emptyFilters: BrowseFilters = { q: '', storeType: '', minimumReached: false, minOwnerRating: '', radiusKm: 25, sort: 'deadline' };

function numberValue(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function stringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function normalizeMembership(value: unknown): CartDetails['membership'] {
  const raw = typeof value === 'string'
    ? value.toLowerCase()
    : value && typeof value === 'object'
      ? String((value as Record<string, unknown>).relationship ?? (value as Record<string, unknown>).status ?? '').toLowerCase()
      : '';
  if (raw === 'owner') return 'owner';
  if (raw === 'active' || raw === 'participant' || raw === 'member') return 'active';
  if (raw === 'former' || raw === 'inactive' || raw === 'former_participant') return 'former';
  return null;
}

export function toDiscoveryCard(record: CartDiscoveryRecord): CartDetails | null {
  const cartId = numberValue(record.cartid, Number.NaN);
  if (!Number.isInteger(cartId)) return null;
  const minimum = numberValue(record.minimumamount);
  const current = numberValue(record.currentamount);
  const ownerId = numberValue(record.owneruserid, Number.NaN);
  const deadline = stringValue(record.deadline);
  const membership = normalizeMembership(record.membership);
  return {
    id: cartId,
    cartid: cartId,
    owner: stringValue(record.owner_name, Number.isInteger(ownerId) ? `Member ${ownerId}` : 'Cart owner'),
    ownerId: Number.isInteger(ownerId) ? ownerId : undefined,
    ownerAverageRating: record.owner_average_rating == null ? null : numberValue(record.owner_average_rating, Number.NaN),
    ownerReviewCount: numberValue(record.owner_review_count),
    storeId: numberValue(record.storeid, Number.NaN),
    store: stringValue(record.store_name, 'Community cart'),
    storeAddress: stringValue(record.store_address) || null,
    storeType: stringValue(record.store_type),
    pickupLocation: stringValue(record.pickup_location, 'Pickup details to be arranged'),
    notes: stringValue(record.notes) || null,
    deadline,
    status: stringValue(record.status, 'Active'),
    participantCount: numberValue(record.participant_count),
    distanceKm: record.distance_km == null ? null : numberValue(record.distance_km, Number.NaN),
    membership,
    isMember: membership === 'owner' || membership === 'active',
    hasParticipated: membership === 'former',
    relationship: membership === 'owner' ? 'owner' : membership === 'active' ? 'participant' : undefined,
    timeLeft: deadline ? Math.max(0, Math.ceil((Date.parse(deadline) - Date.now()) / 60_000)) : 0,
    threshold: minimum,
    curr: current,
  };
}

function getBrowserCoordinates(): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Location is not available in this browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      (error) => reject(new Error(error.code === error.PERMISSION_DENIED
        ? 'Location permission was not granted.'
        : 'Could not determine your location.')),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  });
}

function DashboardPage() {
  const [cards, setCards] = useState<CartDetails[]>([]);
  const [filters, setFilters] = useState<BrowseFilters>(emptyFilters);
  const [coordinates, setCoordinates] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationState, setLocationState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [locationMessage, setLocationMessage] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const navigate = useNavigate();

  const query = useMemo<CartDiscoveryQuery>(() => ({
    q: filters.q.trim() || undefined,
    store_type: filters.storeType || undefined,
    minimum_reached: filters.minimumReached || undefined,
    min_owner_rating: filters.minOwnerRating ? Number(filters.minOwnerRating) : undefined,
    latitude: coordinates?.latitude,
    longitude: coordinates?.longitude,
    radius_km: coordinates ? filters.radiusKm : undefined,
    sort: filters.sort === 'distance' && !coordinates ? 'deadline' : filters.sort,
  }), [filters, coordinates]);

  const load = useCallback(async (signal: AbortSignal) => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const records = await discoverCarts(query, signal);
      if (!signal.aborted) setCards(records.map(toDiscoveryCard).filter((card): card is CartDetails => card !== null));
    } catch (error) {
      if (!signal.aborted) setLoadError(error instanceof Error ? error.message : 'Could not load carts.');
    } finally {
      if (!signal.aborted) setIsLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), filters.q.trim() ? 250 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [load, filters.q, reloadKey]);

  function updateFilters(next: Partial<BrowseFilters>) {
    setFilters((current) => ({ ...current, ...next }));
  }

  async function enableLocation() {
    setLocationState('loading');
    setLocationMessage('');
    try {
      const position = await getBrowserCoordinates();
      setCoordinates(position);
      setLocationState('ready');
      setLocationMessage('Location enabled. Distances are shown and nearby carts can be filtered.');
    } catch (error) {
      setLocationState('error');
      setLocationMessage(error instanceof Error ? error.message : 'Could not determine your location.');
    }
  }

  function clearLocation() {
    setCoordinates(null);
    setLocationState('idle');
    setLocationMessage('Location is off. Carts are shown without distance filtering.');
    setFilters((current) => ({ ...current, sort: current.sort === 'distance' ? 'deadline' : current.sort }));
  }

  function handleJoined(cartId: number, participant: CartParticipant) {
    setCards((current) => current.map((cart) => Number(cart.id) === cartId
      ? { ...cart, curr: cart.curr + numberValue(participant.amountcontributed), membership: 'active', isMember: true, hasParticipated: true }
      : cart));
    navigate(`/messages/${cartId}`);
  }

  return <DashboardContent
    cartList={cards}
    filters={filters}
    onFiltersChange={updateFilters}
    onJoined={handleJoined}
    isLoading={isLoading}
    loadError={loadError}
    onRetry={() => setReloadKey((current) => current + 1)}
    locationState={locationState}
    locationMessage={locationMessage}
    hasLocation={Boolean(coordinates)}
    onEnableLocation={enableLocation}
    onClearLocation={clearLocation}
  />;
}

export default DashboardPage;
