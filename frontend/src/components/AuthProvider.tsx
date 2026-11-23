import { type Session, type User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { createContext, useEffect, useState } from 'react';
import { getSession } from '../services/auth';

interface AuthContextType {
  session: Session | null;
  user: User | null;
  loading: boolean;
};

// here, we create the "global context" to be used by components downstream
export const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  loading: true 
});

export function AuthProvider({ children }: { children: React.ReactElement }) {
  // we declare the user here -- this "anchors" the state to the ProtectedRoute 
  const [currSession, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  // this handles loading the user account into the state variable
  // adapted from Daniel's SettingsPage component, tysm
  useEffect(() => { 
    // get the value of the user from supabase.auth
    getSession().then(session => {
      console.log(`Auth event ${session?.user?.email}`);
      setSession(session);
      setLoading(false);
    });

    // then, provide a listener for changes
    const { 
      data: { subscription } 
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session); 
      setLoading(false); 
    });

    return () => subscription.unsubscribe();
  }, []);

  return (
    // provide the values of the context
    <AuthContext
      value={{
        session: currSession,
        user: currSession?.user ?? null,
        loading: loading
      }}
    >
      {children}
    </AuthContext>
  );
}