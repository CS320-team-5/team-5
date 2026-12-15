import { ArrowRight, Clock, ShoppingBag, Users } from "lucide-react";
import { Link } from "react-router";
import type { ApiCart } from "../../../services/cart";
import type { Contribution } from "../../../services/user";

import { currency } from "../profileFormatting";
const closingTime = new Intl.DateTimeFormat("en-US", { dateStyle: "short", timeStyle: "medium" });
const contributionDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

export function OpenCarts({ carts, stores, activity }: {
  carts: ApiCart[];
  stores?: Map<number, string>;
  activity?: Map<number, { participants?: number; contribution?: Contribution }>;
}) {
  return (
    <div className="profile-cart-grid">
      {carts.map(cart => {
        const detail = activity?.get(cart.cartid);
        const deadline = new Date(cart.deadline);
        return (
          <article className="profile-panel profile-cart" key={cart.cartid}>
            <div className="profile-cart-heading">
              <span className="profile-cart-icon"><ShoppingBag size={17} /></span>
              <div><h3>Cart #{cart.cartid}</h3><p>{stores?.get(cart.storeid) ?? cart.location ?? `Store ${cart.storeid}`}</p></div>
              <span className="profile-status is-open">Open</span>
            </div>
            {!Number.isNaN(deadline.getTime()) && <p className="profile-deadline"><Clock size={13} /> Closes {closingTime.format(deadline)}</p>}
            {activity && <div className="profile-cart-details">
              <div><small>Participants</small><strong><Users size={13} /> {detail?.participants ?? "—"}</strong></div>
              <div><small>Your contribution</small><strong>{detail?.contribution ? currency.format(detail.contribution.amount) : "—"}</strong></div>
              <Link to={`/messages/${cart.cartid}`} aria-label={`View Cart #${cart.cartid}`}>View Cart <ArrowRight size={13} /></Link>
            </div>}
          </article>
        );
      })}
      {carts.length === 0 && <p className="profile-muted">No open carts.</p>}
    </div>
  );
}

export function RecentContributions({ contributions }: { contributions: Contribution[] }) {
  const recent = [...contributions].sort((a, b) => b.date.localeCompare(a.date) || b.cartId - a.cartId).slice(0, 5);
  return (
    <section className="profile-panel">
      <div className="profile-section-heading"><h2>Recent contributions</h2><small>Latest 5 contributions</small></div>
      {recent.length ? <div className="profile-table-scroll"><table className="profile-table">
        <thead><tr><th>Store</th><th>Cart ID</th><th>Amount</th><th>Date joined</th><th>Status</th></tr></thead>
        <tbody>{recent.map(row => <tr key={row.cartId}>
          <td>{row.store}</td><td>#{row.cartId}</td><td><strong>{currency.format(row.amount)}</strong></td>
          <td>{Number.isFinite(Date.parse(row.date)) ? contributionDate.format(new Date(row.date)) : "—"}</td>
          <td><span className={`profile-status ${row.open ? "is-open" : ""}`}>{row.open ? "Open" : row.ended ? "Ended" : "Inactive"}</span></td>
        </tr>)}</tbody>
      </table></div> : <p className="profile-muted">No contributions to display.</p>}
    </section>
  );
}
