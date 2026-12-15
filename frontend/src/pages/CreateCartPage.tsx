// @ts-ignore
import '../styles/createcart.css';
// @ts-ignore
import theme from '../styles/theme.module.css';
import Banner from '../components/Banner';
import { useState, useRef, useEffect, useMemo} from "react";
import { createCart, getActiveCart, toCard } from "../services/cart";
import StoreTagSelector from "../components/StoreTagSelector";
import { getStoreTags, type StoreTag } from "../services/store";
import { useAuth } from "../auth/AuthContext";
import { getCurrentUser, getPublicUser } from "../services/user";
import { UserRoundGroup, PiggyBank } from "lucide-react";
import { GeoapifyGeocoderAutocomplete, GeoapifyContext } from "@geoapify/react-geocoder-autocomplete";
// @ts-ignore
import '../styles/geoapify.css';
// for cart suggestions
import { CartList } from '../components/dashboard/CartList';
import { CartDetails } from '../types/cart';
import { distanceInMiles } from "../utils/distance";

export function CreateCartPage() {
  const { session, status: authStatus } = useAuth();
  const accessToken = session?.access_token;
  const [title, setTitle] = useState("");
  const [titleLoading, setTitleLoading] = useState(true);
  const titleEdited = useRef(false);
  const [locResultsLoading, setLocResultsLoading] = useState(false);
  const [selectedLoc, setSelectedLoc] = useState<{ name: string, lat?: number, lon?: number } | null>(null);

  useEffect(() => {
    if (authStatus === "loading") return;
    const controller = new AbortController();
    const token = accessToken;
    async function loadDefaultTitle() {
      try {
        const profile = token
          ? await getCurrentUser(token, controller.signal)
          : null;
        if (controller.signal.aborted || titleEdited.current) return;
        const name = profile?.name?.trim();
        setTitle(name ? `${name.slice(0, 93)}'s Cart` : "My Cart");
      } catch {
        if (!controller.signal.aborted && !titleEdited.current) {
          setTitle("My Cart");
        }
      } finally {
        if (!controller.signal.aborted) setTitleLoading(false);
      }
    }
    void loadDefaultTitle();
    return () => controller.abort();
  }, [accessToken, authStatus]);

  // @ts-ignore
  const apiKey = import.meta.env.VITE_GEOAPIFY_KEY;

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
      const title = String(formData.get("title") ?? "").trim();
      if (!title || title.length > 100) {setSubmitError("Enter a cart title between 1 and 100 characters.");
        return;
      }
      const storeid = Number(formData.get("store"));
      const minimumamount = String(formData.get("target_min") ?? "");
      const startingAmount = String(formData.get("start_amount") ?? "");
      const notes = String(formData.get("notes-input") ?? "").trim();
      const pickup = selectedLoc;
      const location = pickup?.name.trim() ?? "";

      if (!Number.isInteger(storeid) || storeid <= 0) {
        setSubmitError("Please select a store.");
        return;
      }
      if (!pickup || !location || location.length > 255) {
        setSubmitError("Enter a pickup location between 1 and 255 characters.");
        return;
      }
      if (
        !deadline ||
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
          pickup_latitude: pickup.lat == null ? null : Number(pickup.lat.toFixed(6)),
          pickup_longitude: pickup.lon == null ? null : Number(pickup.lon.toFixed(6))
        });
        setSubmitSuccess(`"${cart.title || title}" was created successfully.`);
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
  const [selectedStore, setSelectedStore] = useState<StoreTag | null>(null);
  const [maxParticipantCount, setMPC] = useState(2);
  const [deadline, setDeadline] = useState<Date | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitSuccess, setSubmitSuccess] = useState("");

  const [cartList, setCartList] = useState<CartDetails[]>([]);
  const [loadError, setLoadError] = useState<string | null>();
  const [cartLoading, setCartLoading] = useState<boolean>(false);
  const [wantNewCart, setWantNewCart] = useState(false);

  function handleSetDate(newDateString: string) {
    const newDate = Date.parse(newDateString);
    if (newDate < Date.now() + 3_600_000) {
      setDeadline(null);
      return;
    }
    // otherwise, update with new
    setDeadline(new Date(newDate));
  }

  useEffect(() => {
    const controller = new AbortController();
    async function loadCarts() {
      setCartLoading(true);
      try {
        const [carts, storeTags] = await Promise.all([
          getActiveCart(controller.signal),
          getStoreTags(controller.signal)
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
        setCartList(
          carts
            .filter(cart => cart.max_participant_count > cart.curr_participant_count)
            .map((cart) => ({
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
        if (!controller.signal.aborted) setCartLoading(false);
      }
    }
    void loadCarts();
    return () => controller.abort();
  }, []);

  const filteredList = useMemo(
    () => {
      const filterList: CartDetails[] = [];
      for (const cart of cartList) {
        // 1. check store tag -- is it the same?
        if (selectedStore?.storeid) {
          if (!cart.storeId || selectedStore.storeid !== cart.storeId)
            continue;
        }
        // 2. check deadline -- is it within 24 hours?
        if (deadline) {
          if (
            !cart.deadline ||
            Math.abs(deadline.getTime() - Date.parse(cart.deadline)) > 86_400_000
          ) continue;
        }
        // 3. check selected location -- is it within 1.5 miles?
        if (selectedLoc?.lat != null && selectedLoc?.lon != null) {
          const distance = distanceInMiles(
            {
              latitude: selectedLoc.lat,
              longitude: selectedLoc.lon,
            },
            cart,
          );

          if (distance === null || distance > 1.5) continue;
        }

        // if none of those triggered, add to filteredList
        filterList.push(cart);
      }

      return filterList;
    },
    [selectedStore, selectedLoc, deadline, cartList]
  );

    return (
    <main id="create-cart-page">
      <Banner />
      <br /><br />
      <div id="form-body">
        <div className="pane-container">
          <div className="create-select-header">
            <div className={theme["page-title"]}>Start a Cart</div>
            <div className={theme["info-text"]}>Set up a shared order so others can add to your cart.</div>
          </div>
          <div>
            <form action="" method="get" id="cart-form" onSubmit={handleFormSubmit}>
              <div className="form-text">
                <label htmlFor="cart-title">1. Cart Title<span className="reqStar">*</span></label>
                <input
                  id="cart-title"
                  name="title"
                  type="text"
                  value={title}
                  onChange={(event) => {
                    titleEdited.current = true;
                    setTitle(event.target.value);
                  }}
                  placeholder={titleLoading ? "Loading your cart title..." : "Name your cart"}
                  disabled={titleLoading || isSubmitting}
                  maxLength={100}
                  required
                />
              </div>
              <div className="form-text">
                <StoreTagSelector
                  value={selectedStore}
                  onChange={setSelectedStore}
                />
              </div>
              <div className="form-text" id="price-section">
                3. Order Minimum & Your Share
                <div id="price-container">
                  <div className={theme["small-text"]}>
                    <label htmlFor="threshold">Target Minimum<span className="reqStar">*</span></label>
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
                    <label htmlFor="start_amount">Total collected</label>
                    <label htmlFor="start_amount">What you're spending<span className="reqStar">*</span></label>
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
                  <span><PiggyBank /></span>
                  <div className={theme["info-text"]}>
                    Future cart participants need to add <span className="notice-text">${Math.max(0,Number(priceValues.targetMin) - Number(priceValues.initValue)).toFixed(2)}</span> to reach minimum
                  </div>
                </div>
              </div>
              <div id="location-section">
                <label htmlFor="location-input" className="form-text">
                  4. Pickup Location (Common Spot)<span className="reqStar">*</span>
                </label>
                <div>
                  <GeoapifyContext apiKey={apiKey}>
                    <GeoapifyGeocoderAutocomplete 
                      placeholder='Search for an address...'
                      lang='en' limit={10}
                      skipSelectionOnArrowKey={true}
                      onRequestStart={() => setLocResultsLoading(true)}
                      onRequestEnd={() => setLocResultsLoading(false)}
                      placeSelect={
                        (place) =>
                          setSelectedLoc({ name: place.properties.formatted, lat: place.properties.lat, lon: place.properties.lon })
                      }
                      onUserInput={(input) => {
                        const name = input.trim();
                        setSelectedLoc(name ? { name } : null);
                      }}
                    >
                    </GeoapifyGeocoderAutocomplete>
                  </GeoapifyContext>
                  { locResultsLoading && <div>Loading...</div> }
                </div>
                <div id="safety-container">
                  <span className="safety-icon" aria-hidden="true" />
                  <div className={theme["small-text"]}>Safety consideration: choose a public location to keep private addresses private.</div>
                  </div>
              </div>
              <div id="deadline-section">
                <label htmlFor="deadline-input" className="form-text">5. Deadline<span className="reqStar">*</span></label>
                <input
                  type="datetime-local" id="deadline-input" name="deadline-input"
                  required onChange={(e) => handleSetDate(e.currentTarget.value)}
                />
                {
                  deadline == null 
                  ? <div role="alert">Please enter a valid deadline at least an hour in advance.</div>
                  : <div role="status">Valid deadline!</div>
                }
              </div>
              <div id="participation-section">
                <label htmlFor="max-participant-count" className='form-text'>6. Max participant count (INCLUDING you)<span className="reqStar">*</span></label>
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
                  At most <span className="notice-text">{maxParticipantCount}</span> people (including you) can contribute to the cart
                </div>
              </div>
              <div id="notes-section">
                <label htmlFor="notes-input" className="form-text">7. Notes (Optional)</label>
                <input
                  type="text" id="notes-input" name="notes-input" maxLength={500} className={theme["info-text"]}
                  placeholder="e.g. Ordering one large pizza, will text when courier arrives"
                />
              </div>
              <div id="want-new-cart-checkbox" className={theme['info-text']}>
                {
                  filteredList.length > 0 ?
                    <>
                      <input 
                        type="checkbox" id="want-new-cart" 
                        name="want-new-cart" checked={wantNewCart} 
                        onChange={() => setWantNewCart(!wantNewCart)}
                      />
                      <label htmlFor="want-new-cart">I have reviewed the available carts, but want to make my own.</label>
                    </>
                  :
                    <>
                      <input
                        type="checkbox" id="want-new-cart"
                        name="want-new-cart" checked disabled
                      />
                      <label htmlFor="want-new-cart">No carts matching.</label>
                    </>
                }
              </div>
              {submitError && <p role="alert">{submitError}</p>}{submitSuccess && <p role="status">{submitSuccess}</p>}
              <button id="submitBtn" type="submit" disabled={isSubmitting || titleLoading || selectedStore === null || deadline === null || (filteredList.length > 0 && !wantNewCart)}>
                {isSubmitting ? "Creating cart..." : "Create Cart"}
              </button>
            </form>
          </div>
        </div>
        <div className="pane-container">
          <div className="create-select-header">
            <div className={theme["page-title"]}>Select a Cart</div>
            <div className={theme["info-text"]}>Alternatively, join an existing cart meeting your needs by simply filling out the form.</div>
          </div>
          {
            cartLoading 
            ? <div>Refreshing carts...</div> 
            : cartList.length === 0 
              ? <div>{loadError}</div>
              : filteredList.length === 0
                ? <div className='notice-text'>No carts match. Probably want to make your own.</div>
                : 
              <>
                <div className='notice-text'>Carts: {filteredList.length}</div>
                <div id="cart-list">
                  <CartList 
                    cartList={filteredList} 
                    onJoined={(cartId, amount) => {
                      setCartList((current) =>
                        current.map((cart) =>
                          cart.id === cartId
                            ? { ...cart, curr: cart.curr + amount }
                            : cart,
                        ),
                      );
                    }}
                  ></CartList>
                </div>
            </>
          }
        </div>
      </div>
    </main>
  );
}
