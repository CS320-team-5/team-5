import { type CartDetails } from '../../types/cart';
import { UserRoundPlus } from "lucide-react";
import { useState, type FormEvent } from 'react';
import { joinCart } from '../../services/cart';
// @ts-ignore
import theme from "../../styles/theme.module.css";

function formatTimeDiff(minutes: number): string {
  // if at least 28 days, display the date itself
  if (minutes >= 40320) {
    const MILLIS_TO_MIN = 60000;
    return Intl.DateTimeFormat("en-US", {
      dateStyle: "short",
      timeStyle: "short"
    }).format(new Date().getTime() + minutes * MILLIS_TO_MIN);
  }

  let output = "";
  const MIN_TO_DAYS = 1440;
  // first get days
  if (minutes > MIN_TO_DAYS) {
    output += `${Math.floor(minutes / MIN_TO_DAYS)}d `;
    minutes %= MIN_TO_DAYS;
  }
  // then get hours
  const MIN_TO_HOURS = 60;
  if (minutes > MIN_TO_HOURS) {
    output += `${Math.floor(minutes / MIN_TO_HOURS)}h `;
    minutes %= MIN_TO_HOURS;
  }
  // finally, get minutes
  if (minutes > 0)
    output += `${minutes}m`;

  return output.trim() + " left";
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

  async function submitJoin(event: FormEvent<HTMLFormElement>) {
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
              {cartDetails.owner}
          </div>
          <div className="timer-pill" style={nearDeadline ? {color: "#B5260B"} : undefined}>
            {formatTimeDiff(cartDetails.timeLeft)}
          </div>
        </div>
        <div className="details-row">
          <div>
            <div className="store-title">{cartDetails.store}</div>
            <div className={`${theme["info-text"]} ${theme["small-font"]}`}>{cartDetails.pickupLocation}</div>
          </div>
          <div className="spots-left-text" style={oneSpotLeft ? {color: "#B5260B"} : undefined}>
            {cartDetails.openSpots} {!oneSpotLeft ? "spots open" : "spot open!"}
          </div>
        </div>
        <div className="status-cell">
          <div className="status-row">
            <div>${cartDetails.curr} of ${cartDetails.threshold} target</div>
            <div style={{color: "#B5260B", fontWeight: 700}}>${amountNeeded} needed</div>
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
        <button
          className="join-button"
          type="button"
          disabled={joinedCarts.has(cartDetails.id)}
          onClick={() => {
            setAmount('');
            setError(null);
            setSelectedCart(cartDetails);
          }}
        >
          <UserRoundPlus size={14} strokeWidth={3}/>
          {joinedCarts.has(cartDetails.id) ? 'Joined' : 'Join Cart'}
        </button>
      </div>
    );
  }).concat(selectedCart ? [
    <div className="join-dialog-backdrop" key="join-dialog">
      <section className="join-dialog" role="dialog" aria-modal="true" aria-labelledby="join-dialog-title">
        <h2 id="join-dialog-title">Join {selectedCart.store}</h2>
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

