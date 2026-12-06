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
import PublicProfilePage from './pages/PublicProfilePage.jsx'
import ForgotPasswordPage from './pages/ForgotPasswordPage.jsx'
import ResetPasswordPage from './pages/ResetPasswordPage.jsx'

function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/messages" element={<RequireAuth><MessagingPage /></RequireAuth>} />
      <Route path="/messages/:cartId" element={<RequireAuth><MessagingPage /></RequireAuth>} />
      <Route path="/signup" element={<SignUpPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route path="/create" element={<RequireAuth><CreateCartPage /></RequireAuth>}/>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<RequireAuth><ResetPasswordPage /></RequireAuth>} />
      <Route path="/settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
      <Route path="/users/:userId" element={<PublicProfilePage />} />
      <Route path="*" element={<LandingPage />} />
    </Routes>
  )
}

export default App
