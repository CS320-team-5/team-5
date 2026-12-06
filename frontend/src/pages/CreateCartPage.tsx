import '../styles/createcart.css';
import '../styles/theme.css';
import Banner from '../components/Banner';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { createCart, joinCart } from '../services/cart';
import { createStore, getStores, StoreRequestError, type Store, type StoreInput } from '../services/store';
import { MapPicker, type Coordinates } from '../components/cart/MapPicker';
import { PlaceSearch } from '../components/cart/PlaceSearch';
import type { PlaceSuggestion } from '../services/locationSearch';
import { getCartMatches, type CartMatch } from '../services/cartMatching';

const normalizeBranchAddress = (value: string) => value
  .toLowerCase()
  .replace(/\bmassachusetts\b/g, 'ma')
  .replace(/\bstreet\b/g, 'st')
  .replace(/\bavenue\b/g, 'ave')
  .replace(/\broad\b/g, 'rd')
  .replace(/\bdrive\b/g, 'dr')
  .replace(/\bunited states(?: of america)?\b/g, '')
  .replace(/\b\d{5}(?:-\d{4})?\b/g, '')
  .replace(/[.,#]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const sameBranch = (left: Store, name: string, address: string) =>
  Boolean(address.trim()) &&
  left.enterprisename.trim().toLowerCase() === name.trim().toLowerCase() &&
  left.address !== null &&
  normalizeBranchAddress(left.address) === normalizeBranchAddress(address);

const isFutureDeadline = (deadline: Date) => deadline.getTime() > Date.now();

export function CreateCartPage() {
  const navigate = useNavigate();
  const cartInFlight = useRef(false);
  const matchCheckInFlight = useRef(false);
  const matchRequestVersion = useRef(0);
  const storeInFlight = useRef(false);
  const pickupLocationVersion = useRef(0);
  const [stores, setStores] = useState<Store[]>([]);
  const [storesLoading, setStoresLoading] = useState(true);
  const [storeError, setStoreError] = useState('');
  const [storeNotice, setStoreNotice] = useState('');
  const [storeName, setStoreName] = useState('');
  const [selectedStore, setSelectedStore] = useState<Store | null>(null);
  const [newStoreType, setNewStoreType] = useState<StoreInput['storetype']>('restaurant');
  const [newStoreAddress, setNewStoreAddress] = useState('');
  const [newStoreMinimum, setNewStoreMinimum] = useState('');
  const [newStoreCoordinates, setNewStoreCoordinates] = useState<Coordinates | null>(null);
  const [showNewStore, setShowNewStore] = useState(false);
  const [isAddingStore, setIsAddingStore] = useState(false);
  const [addStoreError, setAddStoreError] = useState('');
  const [storeMinimum, setStoreMinimum] = useState('');
  const [minimumAmount, setMinimumAmount] = useState('');
  const [ownerAmount, setOwnerAmount] = useState('');
  const [pickupLocation, setPickupLocation] = useState('');
  const [pickupCoordinates, setPickupCoordinates] = useState<Coordinates | null>(null);
  const [deadline, setDeadline] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [geoError, setGeoError] = useState('');
  const [matches, setMatches] = useState<CartMatch[]>([]);
  const [matchesChecked, setMatchesChecked] = useState(false);
  const [checkingMatches, setCheckingMatches] = useState(false);
  const [joiningMatchId, setJoiningMatchId] = useState<number | null>(null);
  const [matchError, setMatchError] = useState('');

  function invalidateMatches() {
    matchRequestVersion.current += 1;
    setMatches([]);
    setMatchesChecked(false);
    setMatchError('');
  }

  useEffect(() => {
    const controller = new AbortController();
    getStores(controller.signal)
      .then((loaded) => { if (!controller.signal.aborted) setStores(loaded); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setStoreError(error instanceof Error ? error.message : 'Could not load stores.'); })
      .finally(() => { if (!controller.signal.aborted) setStoresLoading(false); });
    return () => controller.abort();
  }, []);

  function selectStore(store: Store) {
    setSelectedStore(store);
    setStoreName(store.enterprisename);
    setStoreMinimum(Number(store.minimumorderamount).toFixed(2));
    setMinimumAmount(Number(store.minimumorderamount).toFixed(2));
    setShowNewStore(false);
    setAddStoreError('');
    setStoreNotice('');
    invalidateMatches();
  }

  function handleStoreQuery(value: string) {
    setStoreName(value);
    setSelectedStore(null);
    setStoreMinimum('');
    setStoreNotice('');
    setAddStoreError('');
    setShowNewStore(false);
    setNewStoreAddress('');
    setNewStoreMinimum('');
    setNewStoreCoordinates(null);
    invalidateMatches();
  }

  function selectPlaceForStore(place: PlaceSuggestion) {
    const matchedBranch = stores.find((store) => sameBranch(store, place.name, place.address));
    if (matchedBranch) {
      selectStore(matchedBranch);
      setStoreNotice('We found this branch in CoCart and selected it.');
      return;
    }
    handleStoreQuery(place.name);
    setNewStoreAddress(place.address);
    setNewStoreCoordinates({ latitude: place.latitude, longitude: place.longitude });
    setShowNewStore(true);
    const category = place.category?.toLowerCase() ?? '';
    if (category.includes('shop') || category.includes('supermarket')) setNewStoreType('groceries');
    else if (category.includes('restaurant') || category.includes('food') || category.includes('cafe')) setNewStoreType('restaurant');
    else setNewStoreType('etc');
  }

  async function handleAddStore() {
    if (storeInFlight.current) return;
    const name = storeName.trim();
    const minimum = newStoreMinimum.trim();
    if (!name || name.length > 100) { setAddStoreError('Enter a store name between 1 and 100 characters.'); return; }
    if (!/^\d+(\.\d{1,2})?$/.test(minimum) || Number(minimum) > 99999999.99) {
      setAddStoreError('Enter a valid delivery minimum, such as 0 or 30.00.'); return;
    }
    storeInFlight.current = true;
    setIsAddingStore(true);
    setAddStoreError('');
    const address = newStoreAddress.trim();
    const storeValues: StoreInput = {
      enterprisename: name,
      storetype: newStoreType,
      address: address || null,
      minimumorderamount: minimum,
      latitude: newStoreCoordinates?.latitude.toFixed(6) ?? null,
      longitude: newStoreCoordinates?.longitude.toFixed(6) ?? null,
    };
    try {
      const store = await createStore(storeValues);
      setStores((previous) => [...previous, store]);
      selectStore(store);
    } catch (error) {
      if (error instanceof StoreRequestError && error.status === 409 && address) {
        try {
          const refreshed = await getStores();
          setStores(refreshed);
          const existing = refreshed.find((item) => sameBranch(item, name, address));
          if (existing) {
            selectStore(existing);
            setStoreNotice('This branch already exists and has been selected.');
          } else {
            setAddStoreError(error.message);
          }
        } catch {
          setAddStoreError('This store may already exist. Refresh the store list and select its branch.');
        }
      } else {
        setAddStoreError(error instanceof Error ? error.message : 'Could not add the store.');
      }
    } finally {
      storeInFlight.current = false;
      setIsAddingStore(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (cartInFlight.current || matchCheckInFlight.current) return;
    setSubmitError('');
    if (!selectedStore) { setSubmitError('Please select a store.'); return; }
    const location = pickupLocation.trim();
    const due = new Date(deadline);
    if (!location || location.length > 255) { setSubmitError('Enter a pickup location between 1 and 255 characters.'); return; }
    if (Number.isNaN(due.getTime()) || !isFutureDeadline(due)) { setSubmitError('Please choose a future deadline.'); return; }
    if (!/^\d+(\.\d{1,2})?$/.test(minimumAmount) || Number(minimumAmount) <= 0 || Number(minimumAmount) > 99999999.99) {
      setSubmitError('The cart minimum must be greater than zero.'); return;
    }
    if (!/^\d+(\.\d{1,2})?$/.test(ownerAmount) || Number(ownerAmount) <= 0 || Number(ownerAmount) > 99999999.99) {
      setSubmitError('Your planned amount must be greater than zero.'); return;
    }
    if (!matchesChecked) {
      const requestVersion = ++matchRequestVersion.current;
      matchCheckInFlight.current = true;
      setCheckingMatches(true);
      setMatchError('');
      try {
        const found = await getCartMatches({
          store_id: selectedStore.storeid,
          pickup_latitude: pickupCoordinates?.latitude ?? null,
          pickup_longitude: pickupCoordinates?.longitude ?? null,
          deadline: due.toISOString(),
        });
        if (requestVersion !== matchRequestVersion.current) return;
        const eligible = found.filter((match) => match.membership !== 'owner' && match.membership !== 'active');
        setMatches(eligible);
        setMatchesChecked(true);
        if (eligible.length > 0) return;
      } catch (error) {
        if (requestVersion !== matchRequestVersion.current) return;
        setMatchError(error instanceof Error ? error.message : 'Could not check for matching carts.');
        setMatches([]);
        setMatchesChecked(true);
        return;
      } finally {
        matchCheckInFlight.current = false;
        setCheckingMatches(false);
      }
    }
    await createSelectedCart(location, due);
  }

  async function createSelectedCart(location: string, due: Date) {
    if (!selectedStore || cartInFlight.current) return;
    cartInFlight.current = true;
    setIsSubmitting(true);
    try {
      const cart = await createCart({
        storeid: selectedStore.storeid,
        location,
        deadline: due.toISOString(),
        minimumamount: minimumAmount,
        owneramount: ownerAmount,
        notes: notes.trim() || null,
        pickup_latitude: pickupCoordinates?.latitude.toFixed(6) ?? null,
        pickup_longitude: pickupCoordinates?.longitude.toFixed(6) ?? null,
      });
      navigate(`/messages/${cart.cartid}`);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Could not create the cart.');
    } finally {
      cartInFlight.current = false;
      setIsSubmitting(false);
    }
  }

  async function joinMatchingCart(match: CartMatch) {
    if (cartInFlight.current) return;
    const amount = ownerAmount.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      setMatchError('Enter the amount you plan to contribute before joining a matching cart.');
      return;
    }
    cartInFlight.current = true;
    setJoiningMatchId(match.cartid);
    setMatchError('');
    try {
      await joinCart(match.cartid, amount);
      navigate(`/messages/${match.cartid}`);
    } catch (error) {
      setMatchError(error instanceof Error ? error.message : 'Could not join this cart.');
    } finally {
      cartInFlight.current = false;
      setJoiningMatchId(null);
    }
  }

  function locatePickup() {
    setGeoError('');
    if (!navigator.geolocation) { setGeoError('Location is not available in this browser.'); return; }
    const requestVersion = ++pickupLocationVersion.current;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (requestVersion !== pickupLocationVersion.current) return;
        setPickupLocation('My current location');
        setPickupCoordinates({ latitude: Number(coords.latitude.toFixed(6)), longitude: Number(coords.longitude.toFixed(6)) });
        invalidateMatches();
      },
      (error) => {
        if (requestVersion !== pickupLocationVersion.current) return;
        setGeoError(error.code === 1
          ? 'Location permission was denied. You can still enter the pickup text or select a map pin.'
          : 'Could not get your location. You can still enter the pickup text or select a map pin.');
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  }

  const matchingStores = storeName.trim().length >= 2
    ? stores.filter((store) => store.enterprisename.toLowerCase().includes(storeName.trim().toLowerCase()) || (store.address ?? '').toLowerCase().includes(storeName.trim().toLowerCase())).slice(0, 6)
    : [];
  const minimumDiff = Math.max(0, Number(minimumAmount || 0) - Number(ownerAmount || 0)).toFixed(2);
  const selectedStoreCoordinates = selectedStore?.latitude != null && selectedStore.longitude != null
    ? { latitude: Number(selectedStore.latitude), longitude: Number(selectedStore.longitude) }
    : null;

  return <main id="create-cart-page">
    <Banner />
    <div id="form-section"><div id="form-container">
      <header id="start-cart-header">
        <h1 id="page-title">Start a Cart</h1>
        <div className="info-text">Set up a shared order so others can add to your cart.</div>
      </header>
      <form id="cart-form" onSubmit={handleSubmit}>
        <section className="form-text">
          <PlaceSearch id="store-input" label="1. Store or Restaurant" value={storeName} placeholder="Search a business, branch, or address" disabled={isAddingStore} onValueChange={handleStoreQuery} onSelect={selectPlaceForStore} />
          {storesLoading && <p role="status">Loading store suggestions…</p>}
          {storeError && <p role="alert">{storeError}</p>}
          {storeNotice && <p role="status">{storeNotice}</p>}
          {!selectedStore && Boolean(storeName.trim()) && <div aria-label="Matching CoCart branches" className="store-suggestions">
            {matchingStores.map((store) => <button key={store.storeid} type="button" onClick={() => selectStore(store)}>
              {store.enterprisename}{store.address ? ` — ${store.address}` : ''} (${Number(store.minimumorderamount).toFixed(2)} minimum)
            </button>)}
            {!storesLoading && matchingStores.length === 0 && !storeError && <p>No saved CoCart branch matches yet. Choose a place suggestion or add it manually.</p>}
          </div>}
          {!selectedStore && storeName.trim() && <button className="store-toggle" type="button" disabled={isAddingStore} aria-expanded={showNewStore} onClick={() => setShowNewStore((visible) => !visible)}>
            {showNewStore ? 'Cancel adding store' : 'Add a new store branch manually'}
          </button>}
          {showNewStore && !selectedStore && <div className="new-store-panel">
            <p>Branches with the same store name and address are reused.</p>
            <label htmlFor="new-store-type">Store category</label>
            <select id="new-store-type" value={newStoreType} onChange={(event) => setNewStoreType(event.target.value as StoreInput['storetype'])}>
              <option value="restaurant">Restaurant</option><option value="groceries">Groceries</option><option value="electronics">Electronics</option><option value="etc">Other</option>
            </select>
            <PlaceSearch id="new-store-address" label="Store branch address (optional for online stores)" value={newStoreAddress} placeholder="Search or enter the branch address" onValueChange={(value) => { setNewStoreAddress(value); setNewStoreCoordinates(null); }} onSelect={(place) => { setNewStoreAddress(place.address || place.label); setNewStoreCoordinates({ latitude: place.latitude, longitude: place.longitude }); }} />
            <MapPicker label="Store branch map location" value={newStoreCoordinates} onChange={setNewStoreCoordinates} />
            <label htmlFor="new-store-minimum">Store delivery minimum ($)</label>
            <input id="new-store-minimum" type="number" min="0" step="0.01" value={newStoreMinimum} onChange={(event) => setNewStoreMinimum(event.target.value)} />
            {addStoreError && <p role="alert">{addStoreError}</p>}
            <button type="button" disabled={isAddingStore} onClick={handleAddStore}>{isAddingStore ? 'Adding store…' : 'Add this store branch'}</button>
          </div>}
          {selectedStore && <>
            <p role="status">Store selected: {selectedStore.enterprisename}{selectedStore.address ? ` — ${selectedStore.address}` : ''}</p>
            {selectedStoreCoordinates && Number.isFinite(selectedStoreCoordinates.latitude) && Number.isFinite(selectedStoreCoordinates.longitude) && <MapPicker label="Selected store branch location" value={selectedStoreCoordinates} onChange={() => {}} editable={false} />}
          </>}
        </section>
        <section className="form-text" id="price-section">
          2. Order Minimum &amp; Your Share
          <div id="price-container">
            <div className="small-text"><label htmlFor="threshold">Cart target minimum</label><div className="general-container"><span className="price-text">$</span>
              <input type="number" inputMode="decimal" name="target_min" id="threshold" min="0.01" max="99999999.99" step="0.01" className="price-input" required value={minimumAmount} onChange={(event) => setMinimumAmount(event.target.value)} />
            </div></div>
            <div className="small-text"><label htmlFor="start_amount">What you plan to contribute</label><div className="general-container"><span className="price-text">$</span>
              <input type="number" inputMode="decimal" name="start_amount" id="start_amount" min="0.01" max="99999999.99" step="0.01" className="price-input" required value={ownerAmount} onChange={(event) => setOwnerAmount(event.target.value)} />
            </div></div>
          </div>
          {storeMinimum && <p className="small-text">Store default: ${Number(storeMinimum).toFixed(2)}. This cart's target can be changed without changing the store.</p>}
          <div id="notice-section"><span><img src="/piggy_bank.svg" alt="" /></span><div className="info-text">Future cart participants need to add <span id="diff-text">${minimumDiff}</span> to reach the target.</div></div>
        </section>
        <section id="location-section">
          <PlaceSearch id="location-input" label="3. Pickup Location (Common Spot)" value={pickupLocation} placeholder="Search an address, building, or landmark" onValueChange={(value) => { pickupLocationVersion.current += 1; setPickupLocation(value); setPickupCoordinates(null); invalidateMatches(); }} onSelect={(place) => { pickupLocationVersion.current += 1; setPickupLocation(place.label); setPickupCoordinates({ latitude: place.latitude, longitude: place.longitude }); invalidateMatches(); }} />
          <MapPicker label="Cart pickup map location" value={pickupCoordinates} onChange={(coordinates) => { pickupLocationVersion.current += 1; setPickupCoordinates(coordinates); invalidateMatches(); }} />
          <button type="button" className="geo-location-button" onClick={locatePickup}>Use my current location for pickup</button>
          {geoError && <p role="alert">{geoError}</p>}
          <div className="small-text">Choose a suggested place, adjust its pin, or enter a custom public pickup description. Editing the description clears its pin to prevent mismatched location data.</div>
        </section>
        <section id="deadline-section"><label htmlFor="deadline-input" className="form-text">4. Deadline</label><input type="datetime-local" id="deadline-input" name="deadline-input" required value={deadline} onChange={(event) => { setDeadline(event.target.value); invalidateMatches(); }} /></section>
        <section id="notes-section"><label htmlFor="notes-input" className="form-text">5. Notes (Optional)</label><input type="text" id="notes-input" name="notes-input" maxLength={500} className="info-text" placeholder="e.g. Ordering one large pizza, will text when courier arrives" value={notes} onChange={(event) => setNotes(event.target.value)} /></section>
        {submitError && <p role="alert">{submitError}</p>}
        {matchError && <p role="alert">{matchError}</p>}
        {matches.length > 0 && matchesChecked && <section className="cart-match-panel" aria-label="Matching active carts">
          <h2>Join an existing cart?</h2>
          <p>Open carts already match this store and your pickup time. Join one to combine orders, or continue with your new cart.</p>
          {matches.map((match) => <article key={match.cartid} className="cart-match-card">
            <div>
              <strong>{match.store_name || selectedStore?.enterprisename}</strong>
              <span>{match.location || 'Pickup location not listed'}</span>
              <span>Target ${Number(match.minimumamount).toFixed(2)} · current ${Number(match.currentamount).toFixed(2)}</span>
              {match.match_reasons?.length > 0 && <small>{match.match_reasons.join(' · ')}</small>}
            </div>
            <button type="button" disabled={isSubmitting || checkingMatches || joiningMatchId !== null} onClick={() => joinMatchingCart(match)}>
              {joiningMatchId === match.cartid ? 'Joining…' : match.membership === 'inactive' ? 'Rejoin this cart' : 'Join this cart'}
            </button>
          </article>)}
          <button type="submit" className="continue-create-button" disabled={isSubmitting || checkingMatches || joiningMatchId !== null}>Continue creating my cart</button>
        </section>}
        {matchesChecked && matches.length === 0 && <p role="status" className="match-check-status">No matching carts found. Your cart is ready to create.</p>}
        <button id="submitBtn" type="submit" disabled={isSubmitting || checkingMatches || isAddingStore || !selectedStore || (matchesChecked && matches.length > 0)}>{checkingMatches ? 'Checking for matching carts…' : isSubmitting ? 'Creating cart…' : matchError ? 'Continue without matching' : matchesChecked && matches.length === 0 ? 'Create Cart' : 'Check for matching carts'}</button>
      </form>
    </div></div>
  </main>;
}
