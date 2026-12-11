import { createContext, useContext, useEffect, useState } from "react";
import { login, logout, refresh, onSessionEnded } from "./api";
const Context = createContext(null);
export const useAuth = () => useContext(Context);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState("");
  useEffect(() => {
    let active = true;
    const cleanup = onSessionEnded(() => setUser(null));
    refresh()
      .then((user) => {
        if (active) setUser(user);
      })
      .catch((error) => {
        if (active && error.status !== 401)
          setStartupError("Could not restore your session. Sign in to retry.");
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
      cleanup();
    };
  }, []);
  const signIn = async (body) => setUser(await login(body));
  return (
    <Context.Provider
      value={{ user, ready, signIn, signOut: logout, startupError }}
    >
      {children}
    </Context.Provider>
  );
}
