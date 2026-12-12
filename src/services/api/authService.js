import { supabase } from '../supabase/client';
import { ROUTES } from '../../constants/routes';
import { getAuthRedirectUrl } from '../../utils/authRedirects';

export const authService = {
  async register({ email, password, fullName, role, phone, city }) {
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: getAuthRedirectUrl(
          ROUTES.EMAIL_CONFIRMED,
          window.location.origin,
          import.meta.env.VITE_APP_URL,
        ),
        data: {
          full_name: fullName,
          role,
          phone,
          city,
          ...(role === 'contractor' ? { business_name: fullName } : {}),
        },
      },
    });

    if (authError) throw authError;
    if (!authData?.user) {
      const error = new Error('The signup response did not include an account.');
      error.code = 'signup_incomplete';
      throw error;
    }
    // Database trigger creates profiles atomically, including when confirmation
    // settings mean signUp returns a user without an authenticated session.
    return authData;
  },

  async resendSignupConfirmation(email) {
    const { data, error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: {
        emailRedirectTo: getAuthRedirectUrl(
          ROUTES.EMAIL_CONFIRMED,
          window.location.origin,
          import.meta.env.VITE_APP_URL,
        ),
      },
    });
    if (error) throw error;
    return data;
  },

  async login({ email, password }) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    return data;
  },

  async logout() {
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) throw error;
  },

  async requestPasswordReset(email) {
    const redirectTo = getAuthRedirectUrl(
      ROUTES.RESET_PASSWORD,
      window.location.origin,
      import.meta.env.VITE_APP_URL,
    );
    const { data, error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
    return data;
  },

  async updatePassword(password) {
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session) {
      const error = new Error('A valid authentication session is required to update the password.');
      error.code = 'session_not_found';
      throw error;
    }
    const { data, error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    return data;
  },

  async getCurrentProfile() {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) return null;

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;
    return { ...user, profile: data };
  },
};
