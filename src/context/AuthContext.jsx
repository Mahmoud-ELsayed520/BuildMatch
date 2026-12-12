import React, { createContext, useState, useEffect, useContext, useRef } from 'react';
import { supabase } from '../services/supabase/client';
import { authService } from '../services/api/authService';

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
  const profileLoadedUserId = useRef(null);
  const profileStatusRef = useRef('loading');
  const recoveryUserId = useRef(null);
  const currentUserId = useRef(null);

  const setProfileState = (status, profileValue = null) => {
    profileStatusRef.current = status;
    setProfileStatus(status);
    setProfile(profileValue);
  };

  useEffect(() => {
    let active = true;
    const scheduled = new Set();

    const applyAuthEvent = (event, session) => {
      if (!active) return;

      if (event === 'SIGNED_OUT') {
        profileRequest.current += 1;
        profileLoadedUserId.current = null;
        recoveryUserId.current = null;
        currentUserId.current = null;
        setPasswordRecovery(false);
        setEmailConfirmed(false);
        setUser(null);
        setProfileState('signed_out', null);
        setLoading(false);
        return;
      }

      if (event === 'PASSWORD_RECOVERY') {
        if (session?.user?.id) {
          recoveryUserId.current = session.user.id;
          setPasswordRecovery(true);
        }
      }

      if (recoveryUserId.current
        && session?.user?.id
        && recoveryUserId.current !== session.user.id) {
        recoveryUserId.current = null;
        setPasswordRecovery(false);
      }

      if (event === 'USER_UPDATED'
        && currentUserId.current
        && session?.user?.id
        && currentUserId.current !== session.user.id) {
        return;
      }

      if (event === 'USER_UPDATED') {
        if (!currentUserId.current
          || !session?.user?.id
          || currentUserId.current === session.user.id) {
          setEmailConfirmed(Boolean(session?.user?.email_confirmed_at));
        }
      } else if (session?.user) {
        setEmailConfirmed(Boolean(session.user.email_confirmed_at));
      } else {
        setEmailConfirmed(false);
      }

      const requestId = ++profileRequest.current;
      if (!session?.user) {
        setUser(null);
        profileLoadedUserId.current = null;
        setProfileState('signed_out', null);
        setLoading(false);
        return;
      }

      setUser(session.user);
      if (event !== 'USER_UPDATED'
        || !currentUserId.current
        || currentUserId.current === session.user.id) {
        currentUserId.current = session.user.id;
      }
      if (event === 'PASSWORD_RECOVERY') {
        setLoading(false);
        return;
      }

      const forceProfileReload = event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED';
      if (!forceProfileReload
        && profileLoadedUserId.current === session.user.id
        && profileStatusRef.current === 'ready') {
        setLoading(false);
        return;
      }

      setProfileState('loading', null);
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
            if (data) {
              profileLoadedUserId.current = session.user.id;
              setProfileState('ready', data);
            } else {
              profileLoadedUserId.current = null;
              setProfileState('missing', null);
            }
          }
        } catch {
          if (active && requestId === profileRequest.current) {
            profileLoadedUserId.current = null;
            setProfileState('error', null);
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
        profileLoadedUserId.current = null;
        setUser(null);
        setProfileState('error', null);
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
    const requestId = ++profileRequest.current;
    currentUserId.current = authData.user?.id || null;
    let current;
    try {
      current = await authService.getCurrentProfile();
    } catch {
      setUser(authData.user || null);
      profileLoadedUserId.current = null;
      setProfileState('error', null);
      setLoading(false);
      throw profileError('profile_unavailable');
    }
    if (!current?.profile || current.id !== authData.user?.id) {
      setUser(authData.user || null);
      profileLoadedUserId.current = null;
      setProfileState('missing', null);
      setLoading(false);
      throw profileError('profile_not_found');
    }

    if (requestId === profileRequest.current) {
      profileLoadedUserId.current = authData.user.id;
      setUser(authData.user);
      setProfileState('ready', current.profile);
      setLoading(false);
    }
    return { ...authData, profile: current.profile };
  };

  const register = async (userData) => {
    const authData = await authService.register(userData);
    if (!authData.session) return { ...authData, profileStatus: 'pending_confirmation' };
    const requestId = ++profileRequest.current;
    currentUserId.current = authData.user?.id || null;

    try {
      const current = await authService.getCurrentProfile();
      if (!current?.profile || current.id !== authData.user.id) {
        setUser(authData.user);
        profileLoadedUserId.current = null;
        setProfileState('missing', null);
        setLoading(false);
        return { ...authData, profileStatus: 'missing' };
      }
      if (requestId === profileRequest.current) {
        profileLoadedUserId.current = authData.user.id;
        setUser(authData.user);
        setProfileState('ready', current.profile);
        setLoading(false);
      }
      return { ...authData, profile: current.profile, profileStatus: 'ready' };
    } catch {
      setUser(authData.user);
      profileLoadedUserId.current = null;
      setProfileState('error', null);
      setLoading(false);
      return { ...authData, profileStatus: 'error' };
    }
  };

  const reloadProfile = async () => {
    if (!user) return null;
    const requestId = ++profileRequest.current;
    setLoading(true);
    setProfileState('loading', null);
    try {
      const current = await authService.getCurrentProfile();
      if (!current?.profile || current.id !== user.id) {
        if (requestId === profileRequest.current) {
          profileLoadedUserId.current = null;
          setProfileState('missing', null);
        }
        return null;
      }
      if (requestId === profileRequest.current) {
        profileLoadedUserId.current = user.id;
        setProfileState('ready', current.profile);
      }
      return current.profile;
    } catch {
      if (requestId === profileRequest.current) {
        profileLoadedUserId.current = null;
        setProfileState('error', null);
      }
      return null;
    } finally {
      if (requestId === profileRequest.current) setLoading(false);
    }
  };

  const logout = async () => {
    try {
      await authService.logout();
    } finally {
      profileRequest.current += 1;
      profileLoadedUserId.current = null;
      recoveryUserId.current = null;
      currentUserId.current = null;
      setUser(null);
      setProfileState('signed_out', null);
      setPasswordRecovery(false);
      setEmailConfirmed(false);
    }
  };

  const requestPasswordReset = async (email) => authService.requestPasswordReset(email);
  const resendSignupConfirmation = async (email) => authService.resendSignupConfirmation(email);
  const updatePassword = async (password) => {
    if (!passwordRecovery) {
      const error = new Error('A password recovery session is required.');
      error.code = 'recovery_session_required';
      throw error;
    }
    const result = await authService.updatePassword(password);
    recoveryUserId.current = null;
    setPasswordRecovery(false);
    return result;
  };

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
