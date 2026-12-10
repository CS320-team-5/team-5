import { useEffect, useMemo, useState } from "react";
import Fuse from "fuse.js";
import { DashboardContent } from "../components/dashboard/DashboardContent";
import type { CartDetails } from "../types/cart";
import { getActiveCart, toCard } from "../services/cart";
import { getStoreTags, type StoreTag } from "../services/store";
import {getPublicUser } from "../services/user";
function DashboardPage() {
  const [results, setCartList] = useState<CartDetails[]>([]);
  const [tags, setTags] = useState<StoreTag[]>([]);
  const [query, setQuery] = useState("");
  const [selectedTagId, setSelectedTagId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadCarts() {
      try {
        const [carts, storeTags] = await Promise.all([
          getActiveCart(controller.signal),
          getStoreTags(controller.signal),
        ]);

        if (controller.signal.aborted) return;
        const names = new Map(
          storeTags.map((tag) => [tag.storeid, tag.enterprisename]),
        );
        const ownerIds = [...new Set(carts.map((cart) => cart.owneruserid))];
        const ownerResults = await Promise.allSettled(
          ownerIds.map((id) => getPublicUser(id, controller.signal)),
        );
        if (controller.signal.aborted) return;
        const ownerNames = new Map<number, string>();
        for (const result of ownerResults) {
          if (result.status === "fulfilled") {
            const name = result.value.name?.trim();
            if (name) ownerNames.set(result.value.userid, name);
          }
        }
        setTags(storeTags);
        setCartList(
          carts.map((cart) => ({
            ...toCard(cart),
            store: names.get(cart.storeid) ?? `Store ${cart.storeid}`,
            owner: ownerNames.get(cart.owneruserid) ?? "Community member",
          })),
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoadError(
            error instanceof Error ? error.message : "Could not load carts.",
          );
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void loadCarts();
    return () => controller.abort();
  }, []);
  const cartSearch = useMemo(
    () =>
      new Fuse(results, {
        keys: ["title", "owner", "store", "notes", "pickupLocation"],
        threshold: 0.35,
        ignoreLocation: true,
      }),
    [results],
  );
  const tagSearch = useMemo(
    () =>
      new Fuse(tags, {
        keys: ["enterprisename"],
        threshold: 0.35,
        ignoreLocation: true,
      }),
    [tags],
  );

  const searchText = query.replace(/^[\s#]+/, "").trim();
  const matchingCarts = searchText
    ? cartSearch.search(searchText).map((result) => result.item)
    : results;

  const visibleCarts = matchingCarts.filter(
    (cart) => selectedTagId === null || cart.storeId === selectedTagId,
  );
  const suggestedTags = searchText
    ? tagSearch.search(searchText).map((result) => result.item).slice(0, 5)
    : tags.slice(0, 5);
  const selectedTag = tags.find((tag) => tag.storeid === selectedTagId);

  return (
    <DashboardContent
      cartList={visibleCarts}
      filterList={[]}
      onJoined={(cartId, amount) => {
        setCartList((current) =>
          current.map((cart) =>
            cart.id === cartId
              ? { ...cart, curr: cart.curr + amount }
              : cart,
          ),
        );
      }}
      searchControls={
        <div className="cart-search-controls">
          <label htmlFor="cart-search">
            Search by cart title, owner, store tag, notes, or pickup location
          </label>
          <input
            id="cart-search"
            type="search"
            value={query}
            placeholder="Search carts..."
            maxLength={200}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="cart-tag-filters">
            <button
              className="filter-button"
              type="button"
              aria-pressed={selectedTagId === null}
              onClick={() => setSelectedTagId(null)}
            >
              All tags
            </button>
            {suggestedTags.map((tag) => (
              <button
                className="filter-button"
                key={tag.storeid}
                type="button"
                aria-pressed={selectedTagId === tag.storeid}
                onClick={() => {
                  setSelectedTagId(tag.storeid);
                  setQuery("");
                }}
              >
                #{tag.enterprisename.toLowerCase()}
              </button>
            ))}
          </div>
          {selectedTag && (
            <p role="status">
              Filtering by #{selectedTag.enterprisename.toLowerCase()}
            </p>
          )}
          {(query || selectedTagId !== null) && (
            <button
              className="filter-button"
              type="button"
              onClick={() => {
                setQuery("");
                setSelectedTagId(null);
              }}
            >
              Clear filters
            </button>
          )}
          {isLoading && <p role="status">Loading carts...</p>}
          {loadError && <p role="alert">{loadError}</p>}
          {!isLoading && !loadError && (
            <p role="status">
              {visibleCarts.length === 0
                ? results.length === 0
                  ? "No active carts right now."
                  : "No carts match your search."
                : `${visibleCarts.length} active carts found.`}
            </p>
          )}
        </div>
      }
    />
  );
}
export default DashboardPage;