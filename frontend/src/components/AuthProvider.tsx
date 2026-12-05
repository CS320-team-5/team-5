import { type Session, type User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { createContext, useEffect, useState } from 'react';
import { UserRecord } from "../types/user";
import { getUserData } from '../services/getUser';

interface AuthContextType {
  session: Session | null;
  userInfo: { user: User, data: UserRecord | null} | null;
  loading: boolean;
};

// here, we create the "global context" to be used by components downstream
export const AuthContext = createContext<AuthContextType>({
  session: null,
  userInfo: null,
  loading: true 
});

export function AuthProvider({ children }: { children: React.ReactElement }) {
  // we declare the user here -- this "anchors" the state to the ProtectedRoute 
  const [currSession, setSession] = useState<Session | null>(null);
  const [currUser, setUser] = useState<{ user: User, data: any | null } | null>(null);
  const [loading, setLoading] = useState(true);

  // this handles loading the user account into the state variable
  // adapted from Daniel's SettingsPage component, tysm
  useEffect(() => { 
    // provide a listener for changes
    const { 
      data: { subscription } 
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session); 
      setLoading(false); // still loading only if session found, otherwise false
    });

    return () => subscription.unsubscribe();
  }, []);

  // second useEffect for getting profile info
  const userId = currSession?.user?.id;


  useEffect(() => {
    if (userId) {
      // tiny wrapper around the getUserData function that assigns the acquired values
      const dummyFunc = async (userId: string) => {
        try {
          const data = await getUserData(userId);
          console.log(`user info: ${JSON.stringify(data)}`);
          setUser({ user: currSession.user, data: data });
        } catch (err) {
          console.error(`error retrieving user data: ${err}`);
        } finally {
          setLoading(false);
        }
      }

      dummyFunc(userId);

    } else setLoading(false);
  }, [userId]);

  return (
    // provide the values of the context
    <AuthContext
      value={{
        session: currSession,
        userInfo: currUser,
        loading: loading
      }}
    >
      {children}
    </AuthContext>
  );
}