import React, { createContext, useState, useEffect, useContext, useRef } from 'react';
import { supabase } from '../services/supabase/client';
import { authService } from '../services/api/authService';
import { ROUTES } from '../constants/routes';

export const AuthContext = createContext(null);

function profileError(code) {
  const error = new Error('Your account profile could not be loaded.');
  error.code = code;
  return error;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profileStatus, setProfileStatus] = useState('loading');
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [emailConfirmed, setEmailConfirmed] = useState(false);
  const profileRequest = useRef(0);

  useEffect(() => {
    let active = true;
    const scheduled = new Set();

    const applyAuthEvent = (event, session) => {
      if (!active) return;

      // The client refreshes the token itself. Keep the established profile
      // and route state stable instead of starting another profile read.
      if (event === 'TOKEN_REFRESHED') {
        if (session?.user) setUser(session.user);
        return;
      }

      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      else if (event === 'SIGNED_OUT' || event === 'SIGNED_IN') setPasswordRecovery(false);

      if (event === 'SIGNED_IN' && window.location.pathname === ROUTES.EMAIL_CONFIRMED) {
        setEmailConfirmed(true);
      } else if (event === 'SIGNED_OUT') {
        setEmailConfirmed(false);
      }

      const requestId = ++profileRequest.current;
      if (!session?.user) {
        setUser(null);
        setProfile(null);
        setProfileStatus('signed_out');
        setLoading(false);
        return;
      }

      setUser(session.user);
      setProfile(null);
      setProfileStatus('loading');
      setLoading(true);

      // Do not call another Supabase API from inside onAuthStateChange. Auth
      // callbacks run under the client's auth lock; defer the profile query.
      const timer = window.setTimeout(async () => {
        scheduled.delete(timer);
        try {
          const { data, error } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', session.user.id)
            .maybeSingle();
          if (error) throw error;
          if (active && requestId === profileRequest.current) {
            setProfile(data || null);
            setProfileStatus(data ? 'ready' : 'missing');
          }
        } catch {
          if (active && requestId === profileRequest.current) {
            setProfile(null);
            setProfileStatus('error');
          }
        } finally {
          if (active && requestId === profileRequest.current) setLoading(false);
        }
      }, 0);
      scheduled.add(timer);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange(applyAuthEvent);

    supabase.auth.getSession().then(({ data: { session }, error }) => {
      if (error) throw error;
      if (active && profileRequest.current === 0) applyAuthEvent('INITIAL_SESSION', session);
    }).catch(() => {
      if (active && profileRequest.current === 0) {
        setProfileStatus('error');
        setLoading(false);
      }
    });

    return () => {
      active = false;
      profileRequest.current += 1;
      scheduled.forEach((timer) => window.clearTimeout(timer));
      scheduled.clear();
      subscription?.unsubscribe();
    };
  }, []);

  const login = async (credentials) => {
    const authData = await authService.login(credentials);
    let current;
    try {
      current = await authService.getCurrentProfile();
    } catch {
      setUser(authData.user || null);
      setProfile(null);
      setProfileStatus('error');
      setLoading(false);
      throw profileError('profile_unavailable');
    }
    if (!current?.profile || current.id !== authData.user?.id) {
      setUser(authData.user || null);
      setProfile(null);
      setProfileStatus('missing');
      setLoading(false);
      throw profileError('profile_not_found');
    }

    setUser(authData.user);
    setProfile(current.profile);
    setProfileStatus('ready');
    setLoading(false);
    return { ...authData, profile: current.profile };
  };

  const register = async (userData) => {
    const authData = await authService.register(userData);
    if (!authData.session) return { ...authData, profileStatus: 'pending_confirmation' };

    try {
      const current = await authService.getCurrentProfile();
      if (!current?.profile || current.id !== authData.user.id) {
        setUser(authData.user);
        setProfile(null);
        setProfileStatus('missing');
        setLoading(false);
        return { ...authData, profileStatus: 'missing' };
      }
      setUser(authData.user);
      setProfile(current.profile);
      setProfileStatus('ready');
      setLoading(false);
      return { ...authData, profile: current.profile, profileStatus: 'ready' };
    } catch {
      setUser(authData.user);
      setProfile(null);
      setProfileStatus('error');
      setLoading(false);
      return { ...authData, profileStatus: 'error' };
    }
  };

  const reloadProfile = async () => {
    if (!user) return null;
    const requestId = ++profileRequest.current;
    setLoading(true);
    setProfileStatus('loading');
    try {
      const current = await authService.getCurrentProfile();
      if (!current?.profile || current.id !== user.id) {
        if (requestId === profileRequest.current) {
          setProfile(null);
          setProfileStatus('missing');
        }
        return null;
      }
      if (requestId === profileRequest.current) {
        setProfile(current.profile);
        setProfileStatus('ready');
      }
      return current.profile;
    } catch {
      if (requestId === profileRequest.current) {
        setProfile(null);
        setProfileStatus('error');
      }
      return null;
    } finally {
      if (requestId === profileRequest.current) setLoading(false);
    }
  };

  const logout = async () => {
    await authService.logout();
    profileRequest.current += 1;
    setUser(null);
    setProfile(null);
    setProfileStatus('signed_out');
    setPasswordRecovery(false);
  };

  const requestPasswordReset = async (email) => authService.requestPasswordReset(email);
  const resendSignupConfirmation = async (email) => authService.resendSignupConfirmation(email);
  const updatePassword = async (password) => authService.updatePassword(password);

  const role = profile?.role || null;
  const isLandowner = role === 'landowner';
  const isContractor = role === 'contractor';
  const isAdmin = role === 'admin';

  const value = {
    user,
    profile,
    role,
    isLandowner,
    isContractor,
    isAdmin,
    loading,
    profileStatus,
    passwordRecovery,
    emailConfirmed,
    login,
    register,
    logout,
    reloadProfile,
    requestPasswordReset,
    resendSignupConfirmation,
    updatePassword,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
