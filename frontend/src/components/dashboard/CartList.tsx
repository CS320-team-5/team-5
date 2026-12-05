import { type CartDetails } from '../../types/cart';
import { UserRoundPlus } from "lucide-react";
// @ts-ignore
import theme from "../../styles/theme.module.css";

function formatTimeDiff(minutes: number): string {

  // minutes to 28 days; this threshold is enough to just return a date
  if (minutes > 40320) {
    const deadline = new Date(new Date().getTime() + minutes * 60 * 1000);
    return Intl.DateTimeFormat(
      "en-US", 
      { dateStyle: "short", timeStyle: "short" }
    ).format(deadline);
  }

  const MIN_TO_DAYS = 1440;
  const MIN_TO_HOURS = 60;
  let rem_minutes = minutes;
  let result = "";
  if (rem_minutes >= 1440) {
    const days = Math.floor(rem_minutes / MIN_TO_DAYS);
    rem_minutes %= 1440;
    result += days+"d ";
  } 
  if (rem_minutes >= 60) {
    const hours = Math.floor(rem_minutes / MIN_TO_HOURS);
    rem_minutes %= 60;
    result += hours+"h ";
  }
  if (rem_minutes > 0)
    result += rem_minutes+"m";

  return result.trim() + " left";
}

/** Render the current cart data as cards. */
export function CartList({ cartList }: { cartList: CartDetails[] }) {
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
        <button className="join-button" type="button"><UserRoundPlus size={14} strokeWidth={3}/>Join Cart</button>
      </div>
    );
  });
}

