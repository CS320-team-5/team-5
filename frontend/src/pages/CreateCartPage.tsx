// @ts-ignore
import '../styles/createcart.css';
// @ts-ignore
import theme from '../styles/theme.module.css';
import Banner from '../components/Banner';
import { useEffect, useState } from "react";
import { createCart } from "../services/cart";
import { createStore, type StoreInput } from "../services/store";
import { UserRoundGroup } from "lucide-react";

type StoreOption = {
  storeid: number;
  enterprisename: string;
};

export function CreateCartPage() {
  const d = new Date();
  /** Simply accepts a number, turns it into a string, and pads the start with 0s */
  // getFullYear because getYear is deprecated
  // getMonth+1 because getMonth is 0-based
  // getDate because getDay gets you the DAY OF THE WEEK

  //const navigate = useNavigate();

  const [priceValues, setPriceValues] = useState({
    targetMin: "",
    initValue: "",
  });
  const handleTargetChange: React.ChangeEventHandler<HTMLInputElement> = (e) => {
    const value = e.currentTarget.value;
    if (/^\d*(\.\d{0,2})?$/.test(value)) {
      setPriceValues((previous) => ({ ...previous, targetMin: value }));
    }
  };
  const handleInitChange: React.ChangeEventHandler<HTMLInputElement> = (e) => {
    const value = e.currentTarget.value;
    if (/^\d*(\.\d{0,2})?$/.test(value)) {
      setPriceValues((previous) => ({ ...previous, initValue: value }));
    }
  };
  const handleFormSubmit: React.SubmitEventHandler<HTMLFormElement> =
    async (e) => {
      e.preventDefault();
      if (isSubmitting) return;
      setSubmitError("");
      setSubmitSuccess("");
      const formData = new FormData(e.currentTarget);
      const title = String(formData.get("cart-name") ?? "").trim();
      if (!title || title.length > 100) {
        setSubmitError("Enter a cart name between 1 and 100 characters.");
        return;
      }
      const storeid = Number(formData.get("store"));
      const location = String(formData.get("location-input") ?? "").trim();
      const deadline = new Date(
        String(formData.get("deadline-input") ?? "")
      );
      const minimumamount = String(formData.get("target_min") ?? "");
      const startingAmount = String(formData.get("start_amount") ?? "");
      const notes = String(formData.get("notes-input") ?? "").trim();

      if (!Number.isInteger(storeid) || storeid <= 0) {
        setSubmitError("Please select a store.");
        return;
      }
      if (!location || location.length > 255) {
        setSubmitError("Enter a pickup location between 1 and 255 characters.");
        return;
      }
      if (
        Number.isNaN(deadline.getTime()) ||
        deadline <= new Date()
      ) {
        setSubmitError("Please choose a future deadline.");
        return;
      }
      if (!Number.isFinite(Number(minimumamount)) ||
          Number(minimumamount) <= 0) {
        setSubmitError("The minimum amount must be greater than zero.");
        return;
      }

      if (
        !startingAmount.trim() ||
        !Number.isFinite(Number(startingAmount)) ||
        Number(startingAmount) <= 0
      ) {
        setSubmitError("Your planned amount must be greater than zero.");
        return;
      }

      setIsSubmitting(true);
      try {
        const cart = await createCart({
          title,
          storeid,
          location,
          deadline: deadline.toISOString(),
          minimumamount,
          owneramount: startingAmount,
          max_participant_count: maxParticipantCount,
          notes: notes || null,
        });
        setSubmitSuccess(`Cart ${cart.cartid} created successfully.`);
      } catch (error) {
        setSubmitError(
          error instanceof Error
            ? error.message
            : "Could not create the cart."
        );
      } finally {
        setIsSubmitting(false);
      }
    };

  // keeps track of the max participation count and displays to user;
  // could also use some sort of notice below it to indicate
  const [maxParticipantCount, setMPC] = useState(2);

  const [stores, setStores] = useState<StoreOption[]>([]);
  const [storesLoading, setStoresLoading] = useState(true);
  const [storeError, setStoreError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitSuccess, setSubmitSuccess] = useState("");
  const [storeName, setStoreName] = useState("");
  const [selectedStoreId, setSelectedStoreId] = useState<number | null>(null);
  const [newStoreType, setNewStoreType] = useState<StoreInput["storetype"]>("restaurant");
  const [newStoreAddress, setNewStoreAddress] = useState("");
  const [newStoreMinimum, setNewStoreMinimum] = useState("");
  const [isAddingStore, setIsAddingStore] = useState(false);
  const [addStoreError, setAddStoreError] = useState("");
  const [showNewStore, setShowNewStore] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function loadStores() {
      try {
        const response = await fetch("/api/store", {
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error("Could not load stores.");
        }
        const data: StoreOption[] = await response.json();
        setStores(data);
      } catch (error) {
        if (!controller.signal.aborted) {
          setStoreError(
            error instanceof Error ? error.message : "Could not load stores."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setStoresLoading(false);
        }
      }
    }
    loadStores();
    return () => controller.abort();
  }, []);
  async function handleAddStore() {
    if (isAddingStore) return;
    setAddStoreError("");
    const name = storeName.trim();
    const minimum = newStoreMinimum.trim();
    if (!name || name.length > 100) {
      setAddStoreError("Enter a store name between 1 and 100 characters.");
      return;
    }
    if (
      !/^\d+([.]\d{1,2})?$/.test(minimum) ||
      Number(minimum) > 99999999.99
    ) {
      setAddStoreError("Enter a valid delivery minimum, such as 0 or 30.00.");
      return;
    }
    setIsAddingStore(true);
    try {
      const store = await createStore({
        enterprisename: name,
        storetype: newStoreType,
        address: newStoreAddress.trim() || null,
        minimumorderamount: minimum,
      });
      setStores((previous) => [...previous, store]);
      setStoreName(store.enterprisename);
      setSelectedStoreId(store.storeid);
      setShowNewStore(false);
    } catch (error) {
      setAddStoreError(
        error instanceof Error ? error.message : "Could not add the store."
      );
    } finally {
      setIsAddingStore(false);
    }
  }
const storeSearch = storeName.trim().toLowerCase();
const matchingStores = storeSearch.length >= 2 ? stores.filter((store) => store.enterprisename.toLowerCase().includes(storeSearch)).slice(0, 5) : [];
  return (
    <main id="create-cart-page">
      <Banner />
      <br /><br />
      <div id="form-section">
        <div id="form-container">
          <div id="start-cart-header">
            <div className={theme["page-title"]}>Start a Cart</div>
            <div className={theme["info-text"]}>Set up a shared order so others can add to your cart.</div>
          </div>
          <div>
            <form action="" method="get" id="cart-form" onSubmit={handleFormSubmit}>
              <div className='form-text'>
                <label htmlFor="cart-name">1. Cart Name</label>
                  <input
                    type="text"
                    id="cart-name-input"
                    name="cart-name"
                    maxLength={20}
                    placeholder="Enter a name for the cart (ex: Late Night Taco Bell)"
                    className={theme["info-text"]}
                    required
                  />
              </div>
              <div className="form-text">
                <label htmlFor="store-input">2. Store or Restaurant</label>
                  <input
                    type="text"
                    id="store-input"
                    name="store-name"
                    value={storeName}
                    maxLength={100}
                    placeholder="Search or enter a store name"
                    className={theme["info-text"]}
                    required
                    disabled={isAddingStore}
                    onChange={(event) => {
                      setStoreName(event.target.value);
                      setSelectedStoreId(null);
                      setAddStoreError("");
                      setShowNewStore(false);
                    }}
                  />
                {/* The existing cart submission reads this selected store ID. */}
                <input
                  type="hidden"
                  name="store"
                  value={selectedStoreId ?? ""}
                />
                {storesLoading && <p role="status">Loading store suggestions...</p>}
                {storeError && <p role="alert">{storeError}</p>}
                {selectedStoreId === null && storeName.trim() && (
                  <div aria-label="Matching stores" className="store-suggestions">
                    {matchingStores.map((store) => (
                      <button
                        key={store.storeid}
                        type="button"
                        onClick={() => {
                          setStoreName(store.enterprisename);
                          setSelectedStoreId(store.storeid);
                          setShowNewStore(false);
                        }}
                      >
                        {store.enterprisename}
                      </button>
                    ))}
                    {!storesLoading && storeSearch.length >= 2 && matchingStores.length === 0 && !storeError && (
                      <p>This store is not listed yet.</p>
                    )}
                  </div>
                )}
                    {selectedStoreId === null && storeName.trim() && (
                      <button className="store-toggle" type="button" disabled={isAddingStore}
                        aria-expanded={showNewStore} onClick={() => {
                          setShowNewStore((previous) => !previous);
                          setAddStoreError("");
                        }}
                      >
                        {showNewStore ? "Cancel adding store" : "Add a new store"}
                      </button>
                    )}
                    {selectedStoreId === null && showNewStore && storeName.trim() && (
                      <div className="new-store-panel">
                        <p>Enter the new store's details below.</p>
                      <label htmlFor="new-store-type">Store category</label>
                      <select
                        id="new-store-type"
                        value={newStoreType}
                        onChange={(event) =>
                          setNewStoreType(event.target.value as StoreInput["storetype"])
                        }
                      >
                        <option value="restaurant">Restaurant</option>
                        <option value="groceries">Groceries</option>
                        <option value="electronics">Electronics</option>
                        <option value="etc">Other</option>
                      </select>
                      <label htmlFor="new-store-address">
                        Store address (optional for online stores)
                      </label>
                      <input
                        id="new-store-address"
                        type="text"
                        maxLength={255}
                        value={newStoreAddress}
                        onChange={(event) => setNewStoreAddress(event.target.value)}
                      />
                      <label htmlFor="new-store-minimum">
                        Store delivery minimum ($)
                      </label>
                      <input
                        id="new-store-minimum"
                        type="number"
                        min="0"
                        step="0.01"
                        value={newStoreMinimum}
                        onChange={(event) => setNewStoreMinimum(event.target.value)}
                      />
                      {addStoreError && <p role="alert">{addStoreError}</p>}
                      <button
                        type="button"
                        onClick={handleAddStore}
                        disabled={isAddingStore}
                      >
                        {isAddingStore ? "Adding store..." : "Add this store"}
                      </button>
                    </div>
                  )}
                {selectedStoreId !== null && (
                  <p role="status">Store selected: {storeName}</p>
                )}
              </div>
              <div className="form-text" id="price-section">
                3. Order Minimum & Your Share
                <div id="price-container">
                  <div className={theme["small-text"]}>
                    <label htmlFor="threshold">Target Minimum</label>
                    <div className="general-container">
                      <span className="price-text">$</span>
                      <input
                        type="text" inputMode="decimal" name="target_min"
                        value={priceValues.targetMin} placeholder="0.00"
                        id="threshold" pattern="[0-9]+(\.[0-9][0-9]?)?"
                        className="price-input" required onChange={handleTargetChange} maxLength={10}
                      />
                    </div>
                  </div>
                  <div className={theme["small-text"]} style={{"gap": 4}}>
                    <label htmlFor="start_amount">What you're spending</label>
                    <div className="general-container">
                      <span className="price-text">$</span>
                      <input
                        type="text" inputMode="decimal" name="start_amount"
                        value={priceValues.initValue} placeholder="0.00"
                        id="start_amount" pattern="[0-9]+(\.[0-9][0-9]?)?"
                        className="price-input" required onChange={handleInitChange} maxLength={10}
                      />
                    </div>
                  </div>
                </div>
                <div className="notice-section">
                  <span><img src="/piggy_bank.svg" /></span>
                  <div className={theme["info-text"]}>
                    Future cart participants need to add <span className="notice-text">${Math.max(0,Number(priceValues.targetMin) - Number(priceValues.initValue)).toFixed(2)}</span> to reach minimum
                  </div>
                </div>
              </div>
              <div id="location-section">
                <label htmlFor="location-input" className="form-text">
                  4. Pickup Location (Common Spot)
                </label>
                <input
                  type="text" id="location-input" name="location-input"
                  maxLength={255} list="prev-locations"
                  placeholder="Type or select..." required
                  className={theme["info-text"]}
                />

                <datalist id="prev-locations">
                  <option value="Maritown butterbeer"></option>
                  <option value="Instant fun bust"></option>
                  <option value="Marry's butter green"></option>
                  <option value="Monsoon friend"></option>
                  <option value="Mastodon"></option>
                  <option value="Manstand"></option>
                </datalist>
                <div id="safety-container">
                  <span className="safety-icon" aria-hidden="true" />
                  <div className={theme["small-text"]}>Safety consideration: choose a public location to keep private addresses private.</div>
                  </div>
              </div>
              <div id="deadline-section">
                <label htmlFor="deadline-input" className="form-text">5. Deadline</label>
                <input
                  type="datetime-local" id="deadline-input" name="deadline-input"
                  required
                />
              </div>
              <div id="participation-section">
                <label htmlFor="max-participant-count" className='form-text'>6. Max participant count (including you): {maxParticipantCount}</label>
                <input
                  type="range" id="max-cart-input" name="max-participant-count" className={theme["info-text"]}
                  min={2} max={10} step={1} list="tick-marks" defaultValue={2}
                  onChange={(e) => setMPC(Number(e.target.value))}
                />
                <datalist id="tick-marks">
                  <option value={2} label="2"></option>
                  <option value={3} label="3"></option>
                  <option value={4} label="4"></option>
                  <option value={5} label='5'></option>
                  <option value={6} label='6'></option>
                  <option value={7} label='7'></option>
                  <option value={8} label='8'></option>
                  <option value={9} label='9'></option>
                  <option value={10} label='10'></option>
                </datalist>
              </div>
              <div className="notice-section">
                <span><UserRoundGroup/></span>
                <div className={theme["info-text"]}>
                  You're allowing at most <span className="notice-text">{maxParticipantCount-1}</span> other {maxParticipantCount-1 > 1 ? "people" : "person"} to contribute to the cart
                </div>
              </div>
              <div id="notes-section">
                <label htmlFor="notes-input" className="form-text">7. Notes (Optional)</label>
                <input
                  type="text" id="notes-input" name="notes-input" maxLength={500} className={theme["info-text"]}
                  placeholder="e.g. Ordering one large pizza, will text when courier arrives"
                />
              </div>{submitError && <p role="alert">{submitError}</p>}{submitSuccess && <p role="status">{submitSuccess}</p>}
              <button id="submitBtn" type="submit" disabled={isSubmitting || selectedStoreId === null}>
                {isSubmitting ? "Creating cart..." : "Create Cart"}
              </button>
            </form>
          </div>
        </div>
      </div>
    </main>
  );
}
