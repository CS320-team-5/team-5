// @ts-ignore
import "../styles/settings.css";
// @ts-ignore
import "../styles/dashboard.css";
import Banner from "../components/Banner"
import { useEffect, useState, useContext } from "react";
import { supabase } from "../lib/supabase";
import { AuthContext } from "../components/AuthProvider";

type UserRecord = {
  userid: number;
  name: string;
  email: string;
  location: string;
  authid: string;
};

export default function SettingsPage() {
  //const [user, setUser] = useState<UserRecord | null>(null);
  //const [loading, setLoading] = useState(true);


  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [location, setLocation] = useState("");
  const [saving, setSaving] = useState(false);

  const { userInfo, loading } = useContext(AuthContext);

  // useEffect(() => {
  //   const loadUser = async () => {
  //     try {
  //       const {
  //         data: { user: authUser },
  //       } = await supabase.auth.getUser();

  //       if (!authUser) {
  //         setLoading(false);
  //         return;
  //       }

  //       const { data, error } = await supabase
  //         .from("users")
  //         .select("*")
  //         .eq("authid", authUser.id)
  //         .single();

  //       if (error) {
  //         throw error;
  //       }

  //       setUser(data);
  //     } catch (err) {
  //       console.error("Failed to load user:", err);
  //     } finally {
  //       setLoading(false);
  //     }
  //   };

  //   loadUser();
  // }, []);

  const saveChanges = async () => {
    if (!userInfo || !userInfo.data) return;

    try {
      setSaving(true);

      const { error } = await supabase
        .from("users")
        .update({
          name,
          email,
          location,
        })
        .eq("userid", userInfo.data.userid);

      if (error) {
        throw error;
      }

      alert("Changes saved!");
    } catch (err) {
      console.error(err);
      alert("Failed to save changes.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="dashboard-page">
        <Banner />
        <div className="settings-page">
          <p>Loading...</p>
        </div>
      </div>
    );
  }

  if (!userInfo || !userInfo.data) {
    return (
      <div className="dashboard-page">
        <Banner />
        <div className="settings-page">
          <p>No user profile found.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-page">
    <Banner />
    
    <div className="settings-page">
      <div className="settings-header">
        <div>
          <p className="verified-label">✓ VERIFIED PROFILE</p>
          <h1>Account & Settings</h1>
          <p className="settings-subtitle">
            Manage your neighborhood identity, settlement handles, and cart
            alerts.
          </p>
        </div>

        <div className="status-pill">
          ● Cart Status: Active in 1 cart
        </div>
      </div>

      <div className="settings-layout">
        {/* LEFT COLUMN */}
        <div className="settings-column">
          <section className="settings-card">
            <div className="card-header">
              <h2>Personal Information</h2>
              <span className="badge">Public in Carts</span>
            </div>

            <div className="profile-section">
              <div className="profile-avatar">📷</div>

              <div>
                <h3>{userInfo.data.name}</h3>
                <p>Member since October 2023</p>

                <div className="address-pill">
                  {userInfo.data.location}
                </div>
              </div>
            </div>

            <div className="form-group">
              <label>Full Name</label>
              <input
                type="text"
                value={userInfo.data.name}
                readOnly
              />
            </div>

            <div className="two-column">
              <div className="form-group">
                <label>Email Address</label>
                <input
                  type="email"
                  value={userInfo.data.email}
                  readOnly
                />
              </div>

              <div className="form-group">
                <label>Mobile Phone</label>
                <input
                  type="text"
                  value="(555) 234-8901"
                  readOnly
                />
              </div>
            </div>

            <div className="form-group">
              <label>Location</label>

              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
          </section>

          <section className="settings-card actions-card">
            <button
              className="save-button"
              onClick={saveChanges}
              disabled={saving}
            >
              {saving ? "Saving..." : "Save Changes"}
            </button>

            <div className="bottom-actions">
              <button className="text-button">
                Sign Out
              </button>

              <button className="delete-button">
                Delete Account
              </button>
            </div>
          </section>

          
        </div>

        {/* RIGHT COLUMN */}
        <div className="settings-column right-column">
          <section className="settings-card">
            <div className="card-header">
              <h2>Stats and Record</h2>
            </div>

            <div className="stat-card">
              <span>Total Savings</span>
              <h3>$148.50</h3>
            </div>

            <div className="stat-card">
              <span>Completed Carts</span>
              <h3>18 carts</h3>
            </div>

            <div className="stat-card">
              <span>Average Rating</span>
              <h3>4.79 / 5</h3>
            </div>
          </section>

          <section className="settings-card">
            <h2>Cart Alerts</h2>

            <div className="toggle-row">
              <div>
                <strong>Courier arrival SMS</strong>
                <p>
                  Alert when Co-Cart order is marked as delivered
                </p>
              </div>

              <input type="checkbox" defaultChecked />
            </div>

            <div className="toggle-row">
              <div>
                <strong>Nearby carts opened</strong>
                <p>
                  Alert when users within 10mi initiate a Co-Cart
                </p>
              </div>

              <input type="checkbox" defaultChecked />
            </div>

            <div className="toggle-row">
              <div>
                <strong>Direct Messages</strong>
                <p>
                  Alerts when direct messages are recieved
                </p>
              </div>

              <input type="checkbox" defaultChecked />
            </div>
          </section>
        </div>
      </div>
    </div>
    </div>
  );
}