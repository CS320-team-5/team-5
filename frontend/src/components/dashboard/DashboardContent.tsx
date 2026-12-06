import { Link } from 'react-router';
import Banner from '../Banner';
import { CartList } from './CartList';
import type { CartDetails } from '../../types/cart';
import type { CartParticipant } from '../../services/cart';
import '../../styles/theme.css';
import '../../styles/dashboard.css';

export type BrowseFilters = {
  q: string;
  storeType: string;
  minimumReached: boolean;
  minOwnerRating: '' | '3' | '4';
  radiusKm: number;
  sort: 'deadline' | 'newest' | 'remaining' | 'distance';
};

export function DashboardContent({
  cartList, filters, onFiltersChange, onJoined, isLoading, loadError, onRetry,
  locationState, locationMessage, hasLocation, onEnableLocation, onClearLocation,
}: {
  cartList: CartDetails[];
  filters: BrowseFilters;
  onFiltersChange: (filters: Partial<BrowseFilters>) => void;
  onJoined: (cartId: number, participant: CartParticipant) => void;
  isLoading: boolean;
  loadError: string | null;
  onRetry: () => void;
  locationState: 'idle' | 'loading' | 'ready' | 'error';
  locationMessage: string;
  hasLocation: boolean;
  onEnableLocation: () => void;
  onClearLocation: () => void;
}) {
  return <div className="theme dashboard-page">
    <Banner />
    <main className="browse-main">
      <div className="browse-heading">
        <div>
          <p className="browse-eyebrow">COMMUNITY DELIVERY</p>
          <h1 id="page-title">Find your next group order</h1>
          <p className="info-text">Join neighbors to reach a store’s delivery minimum together.</p>
        </div>
        <Link className="browse-create-link" to="/create">Start a cart</Link>
      </div>
      <section className="browse-toolbar" aria-label="Find carts">
        <label className="browse-search">Search carts
          <input value={filters.q} onChange={(event) => onFiltersChange({ q: event.target.value })} placeholder="Store, owner, or pickup location" />
        </label>
        <label>Store type
          <select value={filters.storeType} onChange={(event) => onFiltersChange({ storeType: event.target.value })}>
            <option value="">All types</option><option value="restaurant">Restaurant</option><option value="groceries">Groceries</option><option value="electronics">Electronics</option><option value="etc">Other</option>
          </select>
        </label>
        <label>Sort by
          <select value={filters.sort} onChange={(event) => onFiltersChange({ sort: event.target.value as BrowseFilters['sort'] })}>
            <option value="deadline">Ending soon</option><option value="newest">Recently created</option><option value="remaining">Closest to minimum</option>{hasLocation && <option value="distance">Nearest to me</option>}
          </select>
        </label>
        <label>Owner rating
          <select value={filters.minOwnerRating} onChange={(event) => onFiltersChange({ minOwnerRating: event.target.value as BrowseFilters['minOwnerRating'] })}>
            <option value="">Any rating</option><option value="3">3+ stars</option><option value="4">4+ stars</option>
          </select>
        </label>
        {hasLocation && <label>Within
          <select value={filters.radiusKm} onChange={(event) => onFiltersChange({ radiusKm: Number(event.target.value) })}>
            <option value={5}>5 km</option><option value={10}>10 km</option><option value={25}>25 km</option><option value={50}>50 km</option>
          </select>
        </label>}
        <label className="browse-minimum-filter"><input type="checkbox" checked={filters.minimumReached} onChange={(event) => onFiltersChange({ minimumReached: event.target.checked })} /> Minimum reached</label>
        <div className="browse-location-controls">
          {hasLocation ? <button type="button" onClick={onClearLocation}>Turn off distance</button> : <button type="button" onClick={onEnableLocation} disabled={locationState === 'loading'}>{locationState === 'loading' ? 'Finding location…' : 'Use my location'}</button>}
        </div>
        {locationMessage && <p className={`browse-location-message ${locationState === 'error' ? 'is-error' : ''}`} role={locationState === 'error' ? 'alert' : 'status'}>{locationMessage}</p>}
      </section>
      {isLoading ? <p className="browse-state" role="status">Loading carts…</p> : loadError ? <div className="browse-error" role="alert">{loadError} <button type="button" onClick={onRetry}>Try again</button></div> : cartList.length ? <CartList cartList={cartList} onJoined={onJoined} /> : <section className="browse-empty"><h2>No matching carts yet</h2><p>Try another search, or start a cart for your next order.</p><Link to="/create">Start a cart</Link></section>}
    </main>
  </div>;
}
