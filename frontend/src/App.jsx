import { Route, Routes } from 'react-router'
import DashboardPage from './pages/DashboardPage.tsx'
import LandingPage from './pages/LandingPage.jsx'
import MessagingPage from './pages/MessagingPage.jsx'
import SignUpPage from './pages/SignUpPage.jsx'
import { CreateCartPage } from './pages/CreateCartPage.tsx'
import LoginPage from './pages/LoginPage.jsx'
import SettingsPage from './pages/SettingsPage.tsx'
import { ProtectedRoute } from './components/ProtectedRoute.tsx';
import { AuthProvider } from './components/AuthProvider.tsx'

function App() {
  return (
    <AuthProvider>
      <Routes>
        {/* PUBLIC ROUTES -- can be accessed without an account */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/signup" element={<SignUpPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<LandingPage />} />


        {/* PRIVATE ROUTES -- only accessible with an account */}
        <Route element={<ProtectedRoute />}>  
          <Route path="/messages" element={<MessagingPage />} />
          <Route path="/messages/:cartId" element={<MessagingPage />} />
          <Route path="/create" element={<CreateCartPage />}/>
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Routes>
    </AuthProvider>
  )
}

export default App
