import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiFetch, getStoredToken, setStoredToken } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(getStoredToken()));
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('cp_dark') === '1');
  const [largeText, setLargeText] = useState(() => localStorage.getItem('cp_large_text') === '1');
  const [language, setLanguage] = useState(() => localStorage.getItem('cp_lang') || 'en');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('cp_dark', darkMode ? '1' : '0');
  }, [darkMode]);

  useEffect(() => {
    document.documentElement.classList.toggle('large-text', largeText);
    localStorage.setItem('cp_large_text', largeText ? '1' : '0');
  }, [largeText]);

  useEffect(() => {
    localStorage.setItem('cp_lang', language);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language === 'hi' ? 'hi' : 'en';
    }
  }, [language]);

  const refreshMe = useCallback(async () => {
    const tok = getStoredToken();
    if (!tok) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiFetch('/api/v1/auth/me');
      setUser(me);
    } catch {
      setStoredToken('');
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const login = async (email, password) => {
    const data = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(data.access_token);
    setUser(data.user);
    return data.user;
  };

  const registerAccount = async (payload) => {
    const data = await apiFetch('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setStoredToken(data.access_token);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      if (getStoredToken()) {
        await apiFetch('/api/v1/auth/logout', { method: 'POST' });
      }
    } catch {
      // ignore error on logout
    }
    setStoredToken('');
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        registerAccount,
        logout,
        refreshMe,
        darkMode,
        setDarkMode,
        largeText,
        setLargeText,
        language,
        setLanguage,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
