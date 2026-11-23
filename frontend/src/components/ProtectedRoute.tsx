import { Outlet, Navigate, useLocation } from "react-router";
import { useContext } from "react";
import { AuthContext } from "./AuthProvider";

export function ProtectedRoute() {
  // get user and loading state from context
  // when used, this triggers a 're-render' of the AuthProvider, which will check if the user is signed in or not
  // this component is used only for routes that require sign-in
  // so the dashboard, login, signup pages don't need to check this
  const { user, loading } = useContext(AuthContext);
  const location = useLocation();

  // if currently loading, provide a small loading message
  if (loading) return <div>Loading...</div>;
  // if user is not logged in, redirect to login instead of letting access page
  console.log(`checking user... ${user}`);
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;

  // if user IS signed in, send to desired location
  return <Outlet />;
}

export default ProtectedRoute;