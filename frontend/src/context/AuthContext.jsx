import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const logout = useCallback(() => { localStorage.removeItem('my-connect-token'); setUser(null); }, []);
  const updateUser = useCallback((updates) => {
    setUser((current) => current ? { ...current, ...updates } : current);
  }, []);
  useEffect(() => {
    if (!localStorage.getItem('my-connect-token')) { setLoading(false); return; }
    api.get('/auth/me').then(({ data }) => setUser(data.data.user)).catch(logout).finally(() => setLoading(false));
  }, [logout]);
  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    localStorage.setItem('my-connect-token', data.data.token);
    setUser(data.data.user);
    return data.data.user;
  };
  const value = useMemo(() => ({ user, loading, login, logout, updateUser }), [user, loading, logout, updateUser, login]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);
