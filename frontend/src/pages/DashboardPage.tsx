import { useEffect, useMemo, useRef, useState } from "react";
import Fuse from "fuse.js";
import { Check, ChevronDown, RotateCcw, SlidersHorizontal } from "lucide-react";
import { DashboardContent } from "../components/dashboard/DashboardContent";
import type { CartDetails } from "../types/cart";
import { getActiveCart, toCard } from "../services/cart";
import { getStoreTags, type StoreTag } from "../services/store";
import {getPublicUser, getProfileRatingCounts } from "../services/user";

type CartSort = "recommended" | "nearest" | "closing" | "rating" | "spots";

const cartSortOptions: { value: CartSort; label: string }[] = [
  { value: "recommended", label: "Recommended" },
  { value: "nearest", label: "Nearest first" },
  { value: "closing", label: "Closing soon" },
  { value: "rating", label: "Highest rated" },
  { value: "spots", label: "Most available spots" },
];

function CartSortDropdown({
  value,
  onChange,
  locationAvailable,
}: {
  value: CartSort;
  onChange: (value: CartSort) => void;
  locationAvailable: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = cartSortOptions.findIndex((option) => option.value === value);
  const selectedOption = cartSortOptions[selectedIndex];

  useEffect(() => {
    if (!open) return;
    const closeWhenOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeWhenOutside);
    return () => document.removeEventListener("pointerdown", closeWhenOutside);
  }, [open]);

  useEffect(() => {
    if (open) optionRefs.current[selectedIndex]?.focus();
  }, [open, selectedIndex]);

  const enabledIndices = cartSortOptions
    .map((option, index) => ({ option, index }))
    .filter(({ option }) => option.value !== "nearest" || locationAvailable)
    .map(({ index }) => index);

  const moveFocus = (currentIndex: number, direction: 1 | -1) => {
    const position = enabledIndices.indexOf(currentIndex);
    const nextPosition = (position + direction + enabledIndices.length) % enabledIndices.length;
    optionRefs.current[enabledIndices[nextPosition]]?.focus();
  };

  return (
    <div
      className="cart-sort-select"
      ref={rootRef}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          setOpen(false);
          triggerRef.current?.focus();
        }
      }}
    >
      <button
        className="cart-sort-trigger"
        type="button"
        ref={triggerRef}
        aria-label={`Sort by: ${selectedOption.label}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="cart-sort-options"
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span>{selectedOption.label}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div
          className="cart-sort-options"
          id="cart-sort-options"
          role="listbox"
          aria-label="Sort options"
        >
          {cartSortOptions.map((option, index) => {
            const disabled = option.value === "nearest" && !locationAvailable;
            return (
              <button
                className="cart-sort-option"
                key={option.value}
                type="button"
                role="option"
                aria-selected={value === option.value}
                disabled={disabled}
                ref={(element) => { optionRefs.current[index] = element; }}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    moveFocus(index, event.key === "ArrowDown" ? 1 : -1);
                  } else if (event.key === "Home" || event.key === "End") {
                    event.preventDefault();
                    const targetIndex = event.key === "Home"
                      ? enabledIndices[0]
                      : enabledIndices[enabledIndices.length - 1];
                    optionRefs.current[targetIndex]?.focus();
                  }
                }}
              >
                <span>{option.label}</span>
                {value === option.value && <Check size={15} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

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
  const [locationRequest, setLocationRequest] = useState(0);
  const [minimumRating, setMinimumRating] = useState(0);
  const [browseLocation, setBrowseLocation] =
    useState<BrowseLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [maximumDistance, setMaximumDistance] =
    useState<number | null>(null);

  useEffect(() => {
    let active = true;

    if (!navigator.geolocation) {
      setLocationError("Your browser does not support location access.");
      setLocating(false);
      return;
    }

    setLocating(true);
    setLocationError("");

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!active) return;

        setBrowseLocation({
          latitude: coords.latitude,
          longitude: coords.longitude,
        });
        setLocating(false);
      },
      (error) => {
        if (!active) return;

        setLocationError(
          error.code === 1
            ? "Location access was denied. Allow access in your browser and try again."
            : "Could not get your location. Please try again.",
        );
        setLocating(false);
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 60000,
      },
    );

    return () => {
      active = false;
    };
  }, [locationRequest]);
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
    : results
  const distances = new Map(
    matchingCarts.map((cart) => [
      cart.id,
      browseLocation ? distanceInMiles(browseLocation, cart) : null,
    ]),
  );
  const visibleCarts = matchingCarts.filter((cart) => {
    const matchesTag =
      selectedTagId === null || cart.storeId === selectedTagId;
    const matchesRating =
      minimumRating === 0 ||
      (cart.ownerRating != null &&
        cart.ownerRating >= minimumRating);
    const distance = distances.get(cart.id);
    const matchesDistance =
      maximumDistance === null ||
      (distance != null && distance <= maximumDistance);
    return matchesTag && matchesRating && matchesDistance;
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
              <SlidersHorizontal size={15} aria-hidden="true" />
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
                <span className="browse-filter-label">Location</span>
                <div className="browse-current-location">
                  <span role="status">
                    {locating
                      ? "Getting your location..."
                      : browseLocation
                        ? "Current location"
                        : "Location unavailable"}
                  </span>
                  <button
                    className="browse-text-button"
                    type="button"
                    disabled={locating}
                    onClick={() =>
                      setLocationRequest((previous) => previous + 1)
                    }
                  >
                    {browseLocation ? "Update location" : "Try again"}
                  </button>
                </div>

                {locationError && <p role="alert">{locationError}</p>}
              </div>
              <div className="cart-rating-filter">
                <div className="browse-slider-heading">
                  <label htmlFor="minimum-owner-rating">
                    Minimum owner rating
                  </label>

                  <span>
                    {minimumRating === 0
                      ? "Any"
                      : `${minimumRating.toFixed(1)}+`}
                  </span>
                </div>

                <input
                  id="minimum-owner-rating"
                  type="range"
                  min="0"
                  max="5"
                  step="0.1"
                  value={minimumRating}
                  aria-valuetext={
                    minimumRating === 0
                      ? "Any rating"
                      : `${minimumRating.toFixed(1)} stars or higher`
                  }
                  onChange={(event) =>
                    setMinimumRating(Number(event.target.value))
                  }
                />

                <div className="browse-slider-endpoints" aria-hidden="true">
                  <span>Any</span>
                  <span>5 stars</span>
                </div>
              </div>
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
                  <p>Allow location access to enable distance filtering.</p>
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
              {(
                query ||
                selectedTagId !== null ||
                minimumRating !== 0 ||
                maximumDistance !== null ||
                sortBy !== "recommended"
              ) && (
                <div className="browse-filter-actions">
                  <button
                    className="browse-clear-filters"
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setSelectedTagId(null);
                      setMinimumRating(0);
                      setMaximumDistance(null);
                      setSortBy("recommended");
                    }}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    Clear filters
                  </button>
                </div>
              )}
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
                    : `${visibleCarts.length} active cart${visibleCarts.length === 1 ? "" : "s"} found.`}
            </p>
            <div className="browse-result-actions">
              <div className="cart-sort-row">
                <span className="browse-sort-label">Sort by</span>
                <CartSortDropdown
                  value={sortBy}
                  onChange={setSortBy}
                  locationAvailable={Boolean(browseLocation)}
                />
              </div>
            </div>
          </div>
        </div>
      }
    />
  );
}
export default DashboardPage;
