import { Route, Routes } from 'react-router'
import DashboardPage from './pages/DashboardPage.tsx'
import LandingPage from './pages/LandingPage.jsx'
import MessagingPage from './pages/MessagingPage.jsx'
import SignUpPage from './pages/SignUpPage.jsx'
import { CreateCartPage } from './pages/CreateCartPage.tsx'
import LoginPage from './pages/LoginPage.jsx'
import SettingsPage from './pages/SettingsPage.tsx'
import RequireAuth from './auth/RequireAuth.jsx'
import AuthCallbackPage from './auth/AuthCallbackPage.jsx'
import ResetPasswordPage from './pages/ResetPasswordPage.jsx'
import ProfilePage from './pages/profilePage.tsx'
import PrivateProfile from './components/profilePage/privateProfile.tsx'

function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/messages" element={<RequireAuth><MessagingPage /></RequireAuth>} />
      <Route path="/messages/:cartId" element={<RequireAuth><MessagingPage /></RequireAuth>} />
      <Route path="/signup" element={<SignUpPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/create" element={<RequireAuth><CreateCartPage /></RequireAuth>}/>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
      <Route path="/profile" element={<RequireAuth><PrivateProfile /></RequireAuth>} />
      <Route path="/profile/:userId" element={<ProfilePage />} />
      <Route path="*" element={<LandingPage />} />
    </Routes>
  )
}

export default App
