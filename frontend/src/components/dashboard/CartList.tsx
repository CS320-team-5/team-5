import { type CartDetails } from '../../types/cart';
import { ShoppingBasket, UserRoundPlus } from "lucide-react";
import { useState } from 'react';
import { joinCart } from '../../services/cart';
import { Link } from "react-router";
// @ts-ignore
import theme from "../../styles/theme.module.css";
import '../../styles/cartlist.css';

function formatTimeLeft(
  minutes: number,
  deadline?: string,
): string {
  if (minutes > 7 * 1440 && deadline) {
    const date = new Date(deadline);
    if (!Number.isNaN(date.getTime())) {
      return `Closes ${date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      })}`;
    }
  }
  if (minutes >= 1440) {
    return `${Math.floor(minutes / 1440)}d left`;
  }
  if (minutes >= 60) {
    return `${Math.floor(minutes / 60)}h left`;
  }
  return minutes > 0 ? `${Math.ceil(minutes)}m left` : "Expired";
}

function formatTimeDiff(minutes: number): string {
  if (!Number.isFinite(minutes)) return "Deadline unavailable";

  const remaining = Math.max(0, Math.ceil(minutes));
  if (remaining === 0) return "Closed";

  if (remaining >= 40320) {
    return Intl.DateTimeFormat("en-US", {
      dateStyle: "short",
    }).format(Date.now() + remaining * 60000);
  }

  const days = Math.floor(remaining / 1440);
  const hours = Math.floor((remaining % 1440) / 60);
  const mins = remaining % 60;
  const parts: string[] = [];

  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (mins) parts.push(`${mins}m`);

  return `${parts.join(" ")} left`;
}

/** Render the current cart data as cards. */
export function CartList({
  cartList,
  onJoined,
}: {
  cartList: CartDetails[];
  onJoined: (cartId: React.Key, amount: number) => void;
}) {
  const [selectedCart, setSelectedCart] = useState<CartDetails | null>(null);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [joinedCarts, setJoinedCarts] = useState<Set<React.Key>>(() => new Set());

  async function submitJoin(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCart || saving) return;
    setSaving(true);
    setError(null);
    try {
      const value = Number(amount);
      await joinCart(Number(selectedCart.id), value.toFixed(2));
      setJoinedCarts((current) => new Set(current).add(selectedCart.id));
      onJoined(selectedCart.id, value);
      setSelectedCart(null);
      setAmount('');
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : 'Could not join the cart.');
    } finally {
      setSaving(false);
    }
  }

  return cartList.map(cartDetails => {
    // initials used in icon for owner account of each cart entry
    const initials = cartDetails.owner.split(' ').reduce((acc, e) => acc + e.charAt(0), '');
    // use this to make "spots" plural or singular in cart entry and also to make text red if true
    const oneSpotLeft = cartDetails.openSpots === 1;
    const isFull = cartDetails.openSpots <= 0;
    const isExpired = cartDetails.timeLeft <= 0;
    // use this to make text for time red if at most 15 m left
    const nearDeadline = cartDetails.timeLeft <= 15;
    // finally, use this to set the width of the progress bar
    const percentage = Math.min(Math.floor(cartDetails.curr / cartDetails.threshold * 100), 100);
    const amountNeeded = Math.max(cartDetails.threshold - cartDetails.curr, 0);
    return (
      <div className="cart-cell" key={cartDetails.id}>
        <div className="details-row">
          <div className="other-account-pill">
            <div className="other-account-initials">{initials}</div>
            {cartDetails.ownerId === undefined ? cartDetails.owner : (
              <Link className="cart-owner-link" to={`/profile/${cartDetails.ownerId}`}>{cartDetails.owner}</Link>
            )}
          </div>
          <div className="timer-pill" style={nearDeadline ? {color: "var(--warning-text-color)"} : undefined}>
            {formatTimeLeft(cartDetails.timeLeft, cartDetails.deadline)}
          </div>
        </div>
        <div className="details-row">
          <div>
            <div className="store-title">
                {cartDetails.title || `Cart #${cartDetails.id}`}
            </div>
            <div className={`${theme["info-text"]} ${theme["small-font"]}`}>
                #{cartDetails.store.toLowerCase()}
            </div>
            <div className={`${theme["info-text"]} ${theme["small-font"]}`}>
                {cartDetails.pickupLocation}
            </div>
          </div>
          <div className="spots-left-text" style={oneSpotLeft ? {color: "var(--warning-text-color)"} : undefined}>
            {cartDetails.openSpots} {!oneSpotLeft ? "spots open" : "spot open!"}
          </div>
        </div>
        <div className="status-cell">
          <div className="status-row">
            <div>${
                Number.isInteger(cartDetails.curr) ? cartDetails.curr : cartDetails.curr.toFixed(2)
              } of ${
                Number.isInteger(cartDetails.threshold) ? cartDetails.threshold : cartDetails.threshold.toFixed(2)
              } target</div>
            <div style={{color: "var(--warning-text-color)", fontWeight: 700}}>${
              Number.isInteger(amountNeeded) ? amountNeeded : amountNeeded.toFixed(2)
            } needed</div>
          </div>
          <div
            className="progress-track"
            role="progressbar"
            aria-label={`${cartDetails.store} delivery minimum`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percentage}
          >
            <div className="progress-fill" style={{ width: `${percentage}%` }}></div>
          </div>
        </div>
        {
          joinedCarts.has(cartDetails.id)
          ? 
            // <button
            //   className="view-cart-button"
            //   type="button"
            //   onClick={() => {
                
            //   }}
            // >
            //   I'm a burger
            // </button>
            <Link className="join-button" to={`/messages/${cartDetails.id}`}>
              <ShoppingBasket size={14} strokeWidth={3}/>
              View Cart
            </Link>
          : <button
              className="join-button"
              type="button"
              disabled={isFull || isExpired}
              onClick={() => {
                setAmount('');
                setError(null);
                setSelectedCart(cartDetails);
              }}
            >
              <UserRoundPlus size={14} strokeWidth={3}/>
              {isExpired ? "Closed": isFull ? "Cart full" : "Join Cart"}
            </button>
        }
      </div>
    );
  }).concat(selectedCart ? [
    <div className="join-dialog-backdrop" key="join-dialog">
      <section className="join-dialog" role="dialog" aria-modal="true" aria-labelledby="join-dialog-title">
        <h2 id="join-dialog-title">
          Join {selectedCart.title || `Cart #${selectedCart.id}`}</h2>
        <p>Enter a positive contribution amount.</p>
        <form onSubmit={submitJoin}>
          <label htmlFor="join-contribution">Your contribution ($)</label>
          <input
            id="join-contribution"
            type="number"
            min="0.01"
            max="99999999.99"
            step="0.01"
            required
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
          {error && <p role="alert">{error}</p>}
          <div className="join-dialog-actions">
            <button type="button" disabled={saving} onClick={() => setSelectedCart(null)}>Cancel</button>
            <button type="submit" disabled={saving}>{saving ? 'Joining…' : 'Confirm join'}</button>
          </div>
        </form>
      </section>
    </div>,
  ] : []);
}

