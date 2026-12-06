import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { MapPin, Star, UserRoundPlus } from 'lucide-react';
import JoinCartDialog, { type JoinedParticipant } from '../cart/JoinCartDialog';
import type { CartDetails } from '../../types/cart';

function money(value: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
}

function deadlineLabel(value?: string) {
  if (!value) return 'Deadline not set';
  const deadline = new Date(value);
  if (Number.isNaN(deadline.getTime())) return 'Deadline unavailable';
  const remaining = deadline.getTime() - Date.now();
  if (remaining <= 0) return 'Deadline passed';
  const minutes = Math.ceil(remaining / 60_000);
  if (minutes < 60) return `Ends in ${minutes} min`;
  if (minutes < 24 * 60) return `Ends in ${Math.floor(minutes / 60)} hr`;
  return `Ends ${deadline.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}

function storeTypeLabel(value?: string) {
  if (!value) return '';
  return value === 'etc' ? 'Other' : value.charAt(0).toUpperCase() + value.slice(1);
}

/** Public, active cart cards with membership-aware navigation and joining. */
export function CartList({
  cartList,
  onJoined,
}: {
  cartList: CartDetails[];
  onJoined: (cartId: number, participant: JoinedParticipant) => void;
}) {
  const [selectedCart, setSelectedCart] = useState<CartDetails | null>(null);
  const navigate = useNavigate();

  return <div className="browse-cart-grid">
    {cartList.map((cart) => {
      const percentage = cart.threshold > 0 ? Math.min(Math.floor(cart.curr / cart.threshold * 100), 100) : 0;
      const amountNeeded = Math.max(cart.threshold - cart.curr, 0);
      const isMember = cart.membership === 'owner' || cart.membership === 'active' || cart.isMember;
      const initials = cart.owner.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
      return <article className="cart-cell" key={cart.id}>
        <div className="browse-card-topline">
          <span className="browse-status"><span aria-hidden="true" className="browse-status-dot" />{cart.status ?? 'Active'}</span>
          {cart.storeType && <span className="browse-type">{storeTypeLabel(cart.storeType)}</span>}
        </div>

        <div className="browse-card-title-row">
          <div className="browse-card-title-group">
            <h2 className="store-title">{cart.store}</h2>
            {cart.storeAddress && <p className="browse-store-address">{cart.storeAddress}</p>}
          </div>
          <span className="timer-pill">{deadlineLabel(cart.deadline)}</span>
        </div>

        <p className="browse-pickup"><MapPin size={16} aria-hidden="true" /><span>{cart.pickupLocation || 'Pickup details to be arranged'}</span></p>
        {cart.notes && <p className="browse-cart-notes">{cart.notes}</p>}

        <div className="browse-owner-row">
          {cart.ownerId ? <Link className="other-account-pill" to={`/users/${cart.ownerId}`}>
            <span className="other-account-initials" aria-hidden="true">{initials}</span>
            <span className="browse-owner-name">{cart.owner}</span>
          </Link> : <span className="other-account-pill">
            <span className="other-account-initials" aria-hidden="true">{initials}</span>
            <span className="browse-owner-name">{cart.owner}</span>
          </span>}
          <span className="browse-rating" aria-label={cart.ownerAverageRating == null
            ? 'No owner rating yet'
            : `${cart.ownerAverageRating.toFixed(1)} out of 5, ${cart.ownerReviewCount ?? 0} reviews`}>
            <Star size={15} aria-hidden="true" fill={cart.ownerAverageRating == null ? 'none' : 'currentColor'} />
            {cart.ownerAverageRating == null ? 'New member' : <>{cart.ownerAverageRating.toFixed(1)} <span>({cart.ownerReviewCount ?? 0})</span></>}
          </span>
        </div>

        <div className="browse-progress-block">
          <div className="browse-progress-labels">
            <span>{money(cart.curr)} of {money(cart.threshold)} minimum</span>
            <strong>{amountNeeded > 0 ? `${money(amountNeeded)} to go` : 'Minimum reached'}</strong>
          </div>
          <div className="progress-track" role="progressbar" aria-label={`${cart.store} minimum order progress`}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage}>
            <div className="progress-fill" style={{ width: `${percentage}%` }} />
          </div>
          <div className="browse-card-meta">
            <span><UserRoundPlus size={15} aria-hidden="true" />{cart.participantCount ?? 0} {(cart.participantCount ?? 0) === 1 ? 'participant' : 'participants'}</span>
            {cart.distanceKm != null && Number.isFinite(cart.distanceKm) && <span>{cart.distanceKm < 1 ? `${Math.round(cart.distanceKm * 1000)} m` : `${cart.distanceKm.toFixed(1)} km`} away</span>}
          </div>
        </div>

        <button className="join-button" type="button" onClick={() => {
          if (isMember) navigate(`/messages/${cart.id}`);
          else setSelectedCart(cart);
        }}>
          {isMember ? 'Open Cart' : <><UserRoundPlus size={16} aria-hidden="true" />{cart.hasParticipated || cart.membership === 'former' ? 'Rejoin Cart' : 'Join Cart'}</>}
        </button>
      </article>;
    })}
    {selectedCart && <JoinCartDialog cart={selectedCart} onClose={() => setSelectedCart(null)} onJoined={onJoined} />}
  </div>;
}
