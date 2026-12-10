import { Link } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import theme from "../styles/theme.module.css"

export default function AppHomeLink({ children, label }) {
  const { session } = useAuth()

  return (
    <Link id="left-banner-part" className={theme["left-banner-part"]} to={session ? '/dashboard' : '/'} aria-label={label}>
      {children}
    </Link>
  )
}
