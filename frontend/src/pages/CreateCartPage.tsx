import '../styles/createcart.css';
import '../styles/theme.css';
import Banner from '../components/Banner';
import { useState, useRef, useEffect} from "react";
import { createCart } from "../services/cart";
import StoreTagSelector from "../components/StoreTagSelector";
import type { StoreTag } from "../services/store";
import { useAuth } from "../auth/AuthContext";
import { getCurrentUser } from "../services/user";

export function CreateCartPage() {
  const { session, status: authStatus } = useAuth();
  const accessToken = session?.access_token;
  const [title, setTitle] = useState("");
  const [titleLoading, setTitleLoading] = useState(true);
  const titleEdited = useRef(false);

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

  const d = new Date();
  /** Simply accepts a number, turns it into a string, and pads the start with 0s */
  const format = (n: number): string => n.toString().padStart(2, '0');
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
      const title = String(formData.get("title") ?? "").trim();
      if (!title || title.length > 100) {setSubmitError("Enter a cart title between 1 and 100 characters.");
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
          notes: notes || null,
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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitSuccess, setSubmitSuccess] = useState("");
    return (
    <main id="create-cart-page">
      <Banner />
      <br /><br />
      <div id="form-section">
        <div id="form-container">
          <div id="start-cart-header">
            <div id="page-title">Start a Cart</div>
            <div className="info-text">Set up a shared order so others can add to your cart.</div>
          </div>
          <div>
            <form action="" method="get" id="cart-form" onSubmit={handleFormSubmit}>
              <div className="form-text">
                <label htmlFor="cart-title">Cart Title</label>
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
                2. Order Minimum & Your Share
                <div id="price-container">
                  <div className="small-text">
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
                  <div className="small-text" style={{"gap": 4}}>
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
                <div id="notice-section">
                  <span><img src="/piggy_bank.svg" /></span>
                  <div className="info-text">
                    Future cart participants need to add <span id="diff-text">${Math.max(0,Number(priceValues.targetMin) - Number(priceValues.initValue)).toFixed(2)}</span> to reach minimum
                  </div>
                </div>
              </div>
              <div id="location-section">
                <label htmlFor="location-input" className="form-text">
                  3. Pickup Location (Common Spot)
                </label>
                <input
                  type="text" id="location-input" name="location-input"
                  maxLength={255} list="prev-locations"
                  placeholder="Type or select..." required
                  className="info-text"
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
                  <span><img src="/lock.svg" /></span>
                  <div className="small-text">Safety consideration: choose a public location to keep private addresses private.</div>
                  </div>
              </div>
              <div id="deadline-section">
                <label htmlFor="deadline-input" className="form-text">4. Deadline</label>
                <input
                  type="datetime-local" id="deadline-input" name="deadline-input"
                  required
                />
              </div>
              <div id="notes-section">
                <label htmlFor="notes-input" className="form-text">5. Notes (Optional)</label>
                <input
                  type="text" id="notes-input" name="notes-input" maxLength={500} className="info-text"
                  placeholder="e.g. Ordering one large pizza, will text when courier arrives"
                />
              </div>{submitError && <p role="alert">{submitError}</p>}{submitSuccess && <p role="status">{submitSuccess}</p>}
              <button id="submitBtn" type="submit" disabled={isSubmitting || titleLoading || selectedStore === null}>
                {isSubmitting ? "Creating cart..." : "Create Cart"}
              </button>
            </form>
          </div>
        </div>
      </div>
    </main>
  );
}
