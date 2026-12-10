import { Link } from 'react-router';
import { CartList } from './CartList';
import { FilterList } from './FilterList';
import Banner from '../Banner';
import { type CartDetails } from '../../types/cart';
// @ts-ignore
import theme from "../../styles/theme.module.css";
// @ts-ignore
import "../../styles/dashboard.css";
import { ShoppingCartPlus } from "lucide-react";
import type { ReactNode } from "react";

export function DashboardContent({
  cartList,
  filterList,
  onJoined,
  searchControls,
}: {
  cartList: CartDetails[];
  filterList: string[];
  onJoined: (cartId: React.Key, amount: number) => void;
  searchControls?: ReactNode;
}) {
  return (
    <div className="dashboard-page">
      <Banner />
      <br /><br />
      <main>
        <div>
          <div style={{display: "flex", alignItems: "center", gap: "4px"}}>
            <div id="circle"></div>
            <div style={{color: "var(--secondary-green)", fontFamily: "Plus Jakarta Sans", fontWeight: "bold", fontSize: "11px"}}>
              LIVE ORDERING
            </div>
          </div>
          <h1 className={theme["page-title"]}>Active Community Carts</h1>
          <div id="summary-and-btn">
            <div className={theme["info-text"]}>
              Find a nearby group order to hit free delivery minimums and split costs.
            </div>
            <Link id="start-cart-button" className={theme["info-text"]} to="/create" aria-current="page">
              <ShoppingCartPlus size={16} /> Start a Cart
            </Link>
          </div>
        </div>
        <br />
        <div id="filter-list">
          {searchControls ?? <FilterList filterList={filterList} />}
        </div>
        <br />
        <div id="cart-list">
          <CartList cartList={cartList} onJoined={onJoined} />
        </div>
      </main>
    </div>
  );
}
