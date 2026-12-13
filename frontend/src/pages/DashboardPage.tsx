import { useEffect, useMemo, useState } from "react";
import Fuse from "fuse.js";
import { DashboardContent } from "../components/dashboard/DashboardContent";
import type { CartDetails } from "../types/cart";
import { getActiveCart, toCard } from "../services/cart";
import { getStoreTags, type StoreTag } from "../services/store";
import {getPublicUser, getProfileRatingCounts } from "../services/user";

type CartSort = "recommended" | "nearest" | "closing" | "rating" | "spots" ;

type BrowseLocation = {
  latitude: number;
  longitude: number;
};

function distanceInMiles(
  origin: BrowseLocation,
  cart: CartDetails,
): number | null {
  const latitude = cart.pickupLatitude;
  const longitude = cart.pickupLongitude;
  if (
    latitude == null ||
    longitude == null ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    return null;
  }
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDifference = radians(latitude - origin.latitude);
  const longitudeDifference = radians(longitude - origin.longitude);
  const value =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(origin.latitude)) *
      Math.cos(radians(latitude)) *
      Math.sin(longitudeDifference / 2) ** 2;
  return 3958.8 * 2 * Math.asin(
    Math.sqrt(Math.min(1, Math.max(0, value))),
  );
}

function ratingFromCounts(counts: number[]): number | null {
  if (counts.length !== 5 || counts.some((count) => !Number.isInteger(count) || count < 0)) {
    return null;
  }
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0) return null;
  const weightedTotal = counts.reduce((sum, count, index) => sum + count * (index + 1), 0, );
  return weightedTotal / total;
}

function DashboardPage() {
  const [results, setCartList] = useState<CartDetails[]>([]);
  const [tags, setTags] = useState<StoreTag[]>([]);
  const [query, setQuery] = useState("");
  const [selectedTagId, setSelectedTagId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<CartSort>("recommended");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pickupQuery, setPickupQuery] = useState("");
  const [minimumRating, setMinimumRating] = useState(0);
  const [browseLocation, setBrowseLocation] =
    useState<BrowseLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [maximumDistance, setMaximumDistance] =
    useState<number | null>(null);

  function useCurrentLocation() {
    if (locating) return;
    if (!navigator.geolocation) {
      setLocationError("Your browser does not support location access.");
      return;
    }
    setLocating(true);
    setLocationError("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setBrowseLocation({latitude: coords.latitude, longitude: coords.longitude,});
        setLocating(false);
      },
      (error) => {
        setLocationError(error.code === 1 ? "Location access was denied. You can still filter by pickup location." : "Could not get your location. Please try again.",);
        setLocating(false);
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 60000,
      },
    );
  }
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
        const ownerIds = [...new Set(carts.map((cart) => cart.owneruserid)),];
        const ownerResults = await Promise.all(
          ownerIds.map(async (id) => {
            const [profile, ratings] = await Promise.allSettled([
              getPublicUser(id, controller.signal),
              getProfileRatingCounts(id, controller.signal),
            ]);
            return {id,
              name:
                profile.status === "fulfilled"
                  ? profile.value.name?.trim()
                  : undefined,
              rating:
                ratings.status === "fulfilled"
                  ? ratingFromCounts(ratings.value)
                  : null,
            };
          }),
        );
        if (controller.signal.aborted) return;
        const ownerNames = new Map<number, string>();
        const ownerRatings = new Map<number, number | null>();
        for (const owner of ownerResults) {
          if (owner.name) ownerNames.set(owner.id, owner.name);
          ownerRatings.set(owner.id, owner.rating);
        }
        setTags(storeTags);
        setCartList(
          carts.map((cart) => ({
            ...toCard(cart),
            store: names.get(cart.storeid) ?? `Store ${cart.storeid}`,
            owner: ownerNames.get(cart.owneruserid) ?? "Community member",
            ownerRating: ownerRatings.get(cart.owneruserid) ?? null,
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
  const pickupText = pickupQuery.trim().toLowerCase();
  const distances = new Map(
    matchingCarts.map((cart) => [
      cart.id,
      browseLocation ? distanceInMiles(browseLocation, cart) : null,
    ]),
  );
  const visibleCarts = matchingCarts.filter((cart) => {
    const matchesTag =
      selectedTagId === null || cart.storeId === selectedTagId;
    const matchesLocation =
      !pickupText ||
      cart.pickupLocation.toLowerCase().includes(pickupText);
    const matchesRating =
      minimumRating === 0 ||
      (cart.ownerRating != null &&
        cart.ownerRating >= minimumRating);
    const distance = distances.get(cart.id);
    const matchesDistance =
      maximumDistance === null ||
      (distance != null && distance <= maximumDistance);
    return (
      matchesTag &&
      matchesLocation &&
      matchesRating &&
      matchesDistance
    );
  });
  if (sortBy !== "recommended") {
    visibleCarts.sort((a, b) => {
      let difference = 0;
      if (sortBy === "nearest") {
        difference =
          (distances.get(a.id) ?? Number.POSITIVE_INFINITY) -
          (distances.get(b.id) ?? Number.POSITIVE_INFINITY);
      } else if (sortBy === "closing") {
        const aDeadline = a.deadline
          ? Date.parse(a.deadline)
          : Number.POSITIVE_INFINITY;
        const bDeadline = b.deadline
          ? Date.parse(b.deadline)
          : Number.POSITIVE_INFINITY;
        difference = aDeadline - bDeadline;
      } else if (sortBy === "rating") {
        difference =
          (b.ownerRating ?? -1) - (a.ownerRating ?? -1);
      } else if (sortBy === "spots") {
        const aSpots = Number.isFinite(a.openSpots)
          ? a.openSpots
          : -1;
        const bSpots = Number.isFinite(b.openSpots)
          ? b.openSpots
          : -1;

        difference = bSpots - aSpots;
      }

      return difference || Number(a.id) - Number(b.id);
    });
  }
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
        <div className="cart-search-controls browse-controls">
          <div className="browse-location-bar">
            <span>
              {browseLocation
                ? "Using your current location"
                : "Find carts near you"}
            </span>
            <button
              className="browse-text-button"
              type="button"
              disabled={locating}
              onClick={useCurrentLocation}
            >
              {locating
                ? "Getting location..."
                : browseLocation
                  ? "Update my location"
                  : "Use my location"}
            </button>
          </div>
          {locationError && <p role="alert">{locationError}</p>}
          <div className="browse-search-row">
            <label className="browse-sr-only" htmlFor="cart-search">
              Search by cart title, owner, store tag, notes, or pickup location
            </label>
            <input
              id="cart-search"
              type="search"
              value={query}
              placeholder="Search carts, stores, people..."
              maxLength={200}
              onChange={(event) => setQuery(event.target.value)}
            />
            <button
              className="filter-button cart-filters-toggle"
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="cart-filter-panel"
              onClick={() => setFiltersOpen((previous) => !previous)}
            >
              Filters
            </button>
          </div>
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
          {filtersOpen && (
            <section
              id="cart-filter-panel"
              className="cart-filter-panel"
              aria-label="Cart filters"
            >
              <div className="cart-location-filter">
                <label htmlFor="pickup-filter">Pickup location</label>
                <input
                  id="pickup-filter"
                  type="search"
                  placeholder="Building or pickup spot"
                  maxLength={255}
                  value={pickupQuery}
                  onChange={(event) =>
                    setPickupQuery(event.target.value)
                  }
                />
              </div>
              <fieldset className="cart-rating-filter">
                <legend>Minimum owner rating</legend>
                <div className="cart-rating-options">
                  {[
                    { value: 0, label: "Any" },
                    { value: 4, label: "4+" },
                    { value: 4.8, label: "4.8+" },
                  ].map((option) => (
                    <label key={option.value}>
                      <input
                        type="radio"
                        name="minimum-owner-rating"
                        value={option.value}
                        checked={minimumRating === option.value}
                        onChange={() => setMinimumRating(option.value)}
                      />
                      {option.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="cart-distance-filter">
                <label className="cart-distance-toggle">
                  <input
                    type="checkbox"
                    checked={maximumDistance !== null}
                    disabled={!browseLocation}
                    onChange={(event) =>
                      setMaximumDistance(
                        event.target.checked ? 5 : null,
                      )
                    }
                  />
                  Limit pickup distance
                </label>
                {!browseLocation && (
                  <p>Use my location above to enable distance filtering.</p>
                )}
                {maximumDistance !== null && (
                  <>
                    <label htmlFor="pickup-distance">
                      Pickup distance: {maximumDistance} miles
                    </label>

                    <input
                      id="pickup-distance"
                      type="range"
                      min="1"
                      max="50"
                      step="1"
                      value={maximumDistance}
                      aria-valuetext={`${maximumDistance} miles`}
                      onChange={(event) =>
                        setMaximumDistance(Number(event.target.value))
                      }
                    />
                    <p>
                      Straight-line distance. Only carts with a mapped
                      pickup spot are included.
                    </p>
                  </>
                )}
              </div>
            </section>
          )}
          {selectedTag && (
            <span className="browse-sr-only" role="status">
              Filtering by #{selectedTag.enterprisename.toLowerCase()}
            </span>
          )}
          {loadError && <p role="alert">{loadError}</p>}
          <div className="browse-results-row">
            <p className="browse-result-count" role="status">
              {isLoading
                ? "Loading carts..."
                : loadError
                  ? "Carts unavailable"
                  : visibleCarts.length === 0
                    ? results.length === 0
                      ? "No active carts right now."
                      : "No carts match your search."
                    : `${visibleCarts.length} active carts found.`}
            </p>
            <div className="browse-result-actions">
              {(
                query ||
                selectedTagId !== null ||
                pickupQuery ||
                minimumRating !== 0 ||
                maximumDistance !== null ||
                sortBy !== "recommended"
              ) && (
                <button
                  className="browse-text-button"
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setSelectedTagId(null);
                    setPickupQuery("");
                    setMinimumRating(0);
                    setMaximumDistance(null);
                    setSortBy("recommended");
                  }}
                >
                  Clear filters
                </button>
              )}
              <div className="cart-sort-row">
                <label className="browse-sr-only" htmlFor="cart-sort">
                  Sort by
                </label>

                <select
                  id="cart-sort"
                  value={sortBy}
                  onChange={(event) =>
                    setSortBy(event.target.value as CartSort)
                  }
                >
                  <option value="recommended">Recommended</option>
                  <option value="nearest" disabled={!browseLocation}>
                    Nearest first
                  </option>
                  <option value="closing">Closing soon</option>
                  <option value="rating">Highest rated</option>
                  <option value="spots">Most available spots</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      }
    />
  );
}
export default DashboardPage;