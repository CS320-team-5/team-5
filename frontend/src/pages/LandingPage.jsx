import { ArrowRight, MapPin, ShoppingBag, ShoppingBasket, UsersRound } from 'lucide-react'
import { Link } from 'react-router'
import Banner from '../components/Banner'
import theme from '../styles/theme.module.css'
import '../styles/landing.css'

const exampleParticipants = [
  { name: 'Alex', role: 'Host' },
  { name: 'Sam', role: 'Member' },
]
const deliveryMinimum = 50
const contributed = 35
const exampleProgress = `$${contributed} of $${deliveryMinimum}`

function LandingPage() {
  return (
    <div className="landing-page">
      <Banner
        publicLinks={{
          navigation: <a className={theme['banner-button']} href="#how-it-works">How it works</a>,
          account: (
            <>
              <Link className={`${theme['account-pill']} landing-login`} to="/login">Log In</Link>
              <Link className="landing-button" to="/signup">Sign Up</Link>
            </>
          ),
        }}
      />

      <main>
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-intro">
            <h1 id="landing-title">Meet the delivery minimum, together.</h1>
            <p>
              Find someone nearby to share an order from your favorite store,
              reach the delivery minimum, and plan pickup together.
            </p>
            <div className="landing-actions" id="get-started">
              <Link className="landing-button" to="/dashboard">
                Find a cart <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <Link className="landing-button landing-button-secondary" to="/create">Start a cart</Link>
            </div>
          </div>

          <div className="landing-example">
            <div className="landing-example-cart">
              <div className="landing-example-header">
                <ShoppingBag className="landing-icon" aria-hidden="true" />
                <div>
                  <p>Example cart</p>
                  <h2>Grocery order</h2>
                </div>
              </div>
              <div className="landing-example-progress">
                <div className="landing-example-row">
                  <span id="example-minimum">Delivery minimum</span>
                  <strong>{exampleProgress}</strong>
                </div>
                <progress
                  value={contributed}
                  max={deliveryMinimum}
                  aria-labelledby="example-minimum"
                  aria-valuetext={exampleProgress}
                />
              </div>
              <ul className="landing-contributions" aria-label="Example participants" role="list">
                {exampleParticipants.map(({ name, role }) => (
                  <li className="landing-example-row" key={name}>
                    <span>
                      <span className={`${theme['account-initials']} landing-initial`} aria-hidden="true">{name[0]}</span>
                      {name}
                    </span>
                    <strong>{role}</strong>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="how-it-works" aria-labelledby="landing-steps-title">
          <h2 id="landing-steps-title">How it works</h2>
          <ol className="landing-steps" role="list">
            <li>
              <ShoppingBasket className="landing-icon" aria-hidden="true" />
              <h3>Find or start a cart</h3>
              <p>Browse group orders nearby or start a cart at your favorite store.</p>
            </li>
            <li>
              <UsersRound className="landing-icon" aria-hidden="true" />
              <h3>Combine your orders</h3>
              <p>Team up with other shoppers to reach the store’s delivery minimum.</p>
            </li>
            <li>
              <MapPin className="landing-icon" aria-hidden="true" />
              <h3>Coordinate pickup</h3>
              <p>Use the cart chat to confirm payment details and agree on a pickup spot.</p>
            </li>
          </ol>
        </section>
      </main>

      <footer>Co-Cart · Est. 2026</footer>
    </div>
  )
}

export default LandingPage
