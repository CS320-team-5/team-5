import { useState, useEffect } from 'react'
import { DashboardContent } from '../components/dashboard/DashboardContent';
import { sampleFilters } from '../data/dashboard';
import { type CartDetails } from '../types/cart';
import { getActiveCart, toCard } from '../services/cart';
import { getPublicUser } from '../services/user';

function DashboardPage() {
  const [results, setCartList] = useState<CartDetails[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect (() => {
    const controller = new AbortController();
    async function loadCarts(){
      try{
        const carts = await getActiveCart(controller.signal);
        const ownerIds = [...new Set(carts.map(cart => cart.owneruserid))];
        const profiles = await Promise.allSettled(
          ownerIds.map(id => getPublicUser(id, controller.signal)),
        );
        const ownerNames = new Map<number, string>();
        for (const profile of profiles) {
          if (profile.status === "fulfilled" && profile.value.name?.trim()) {
            ownerNames.set(profile.value.userid, profile.value.name.trim());
          }
        }

        if(!controller.signal.aborted){
          setCartList(carts.map(cart => toCard(cart, ownerNames.get(cart.owneruserid))));
        }
      }
      catch(error:unknown){
        if(!controller.signal.aborted){
          setLoadError(
            error instanceof Error ? error.message : "Could not load carts.",
          );
        }
      } finally {
        if(!controller.signal.aborted){
          setIsLoading(false);
      }
    }
  }

  void loadCarts();
  return () => controller.abort();

  }, []); 

  return (
    <>
      {isLoading && <p role="status">Loading carts…</p>}
      {loadError && <p role="alert">{loadError}</p>}
      {!isLoading && !loadError && results.length === 0 && (
        <p role="status">No active carts right now.</p>
      )}
      <DashboardContent
        cartList={results}
        filterList={sampleFilters}
        onJoined={(cartId, amount) => {
          setCartList((current) => current.map((cart) =>
            cart.id === cartId
              ? {
                  ...cart,
                  curr: cart.curr + amount,
                  openSpots: Math.max(0, cart.openSpots - 1),
                }
              : cart
          ));
        }}
      />
    </>
  );
}

export default DashboardPage
