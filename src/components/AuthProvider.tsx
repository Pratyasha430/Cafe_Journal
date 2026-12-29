import {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import {
  AuthenticateWithRedirectCallback,
  ClerkProvider,
  useAuth,
  useClerk,
  useSignIn,
  useSignUp,
  useUser,
} from '@clerk/react';
import type {AppUser} from '../lib/authTypes';
import {enterCafeFinder, registerClerkLandingBridge} from '../lib/landingAuth';
import {setSupabaseAuthBridge} from '../lib/supabase';

const CLERK_PUBLISHABLE_KEY =
  (import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined)?.trim() || '';

export const isClerkConfigured = /^pk_(test|live)_/.test(CLERK_PUBLISHABLE_KEY);

interface AuthContextValue {
  user: AppUser | null;
  emailVerified: boolean;
  authReady: boolean;
  authError: string;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  resendVerificationEmail: () => Promise<boolean>;
  refreshVerificationStatus: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  emailVerified: false,
  authReady: false,
  authError: '',
  signInWithGoogle: async () => {},
  signOut: async () => {},
  resendVerificationEmail: async () => false,
  refreshVerificationStatus: async () => false,
});

function formatClerkError(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const obj = err as {longMessage?: string; message?: string; errors?: Array<{longMessage?: string; message?: string}>};
    if (obj.longMessage) return obj.longMessage;
    if (obj.message) return obj.message;
    if (Array.isArray(obj.errors) && obj.errors[0]) {
      return obj.errors[0].longMessage || obj.errors[0].message || 'Authentication failed.';
    }
  }
  if (err instanceof Error && err.message) return err.message;
  return 'Could not complete authentication right now. Please try again.';
}

function ClerkOAuthCallbackHandler() {
  const [isCallback] = useState(
    () =>
      typeof window !== 'undefined' &&
      (window.location.search.includes('clerk_oauth=callback') ||
        window.location.pathname === '/sso-callback' ||
        window.location.hash.includes('sso-callback')),
  );

  useEffect(() => {
    if (!isCallback) return;
    // Unhide #root so the OAuth callback handler & loading screen are visible on redirect return
    const shell = document.getElementById('landing-shell');
    const root = document.getElementById('root');
    if (shell) shell.style.display = 'none';
    if (root) root.style.display = 'block';
  }, [isCallback]);

  if (!isCallback) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#F3E9DA] text-[#3B2A20]">
      <div className="text-center space-y-2">
        <p className="font-display text-lg font-semibold">Completing sign-in…</p>
        <p className="text-xs text-[#6B5444]">Returning you to Cafe Journal.</p>
      </div>
      <AuthenticateWithRedirectCallback
        signInFallbackRedirectUrl="/"
        signUpFallbackRedirectUrl="/"
        continueSignUpUrl="/"
      />
    </div>
  );
}

function ClerkAuthBridge({children}: {children: React.ReactNode}) {
  const {isLoaded: isUserLoaded, user: clerkUser} = useUser();
  const {isLoaded: isAuthLoaded, getToken} = useAuth();
  const clerk = useClerk();
  const {signIn} = useSignIn();
  const {signUp} = useSignUp();
  const [authError, setAuthError] = useState('');

  const authReady = isUserLoaded && isAuthLoaded;

  const appUser: AppUser | null = useMemo(() => {
    if (!clerkUser) return null;
    const primaryEmail = clerkUser.primaryEmailAddress;
    const emailVerified = primaryEmail?.verification?.status === 'verified';
    return {
      uid: clerkUser.id,
      email: primaryEmail?.emailAddress ?? null,
      displayName: clerkUser.fullName || clerkUser.firstName || clerkUser.username || null,
      emailVerified: Boolean(emailVerified),
      photoURL: clerkUser.imageUrl || null,
    };
  }, [clerkUser]);

  // Keep Supabase client synced with Clerk session JWT
  useEffect(() => {
    if (!authReady || !appUser) {
      setSupabaseAuthBridge(null, null);
      return;
    }
    setSupabaseAuthBridge(() => getToken(), appUser);
  }, [authReady, appUser, getToken]);

  // If user landed back from Google OAuth callback and is now signed in, clean URL and enter app
  useEffect(() => {
    if (!authReady || !appUser) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('clerk_oauth') === 'callback') {
      params.delete('clerk_oauth');
      const qs = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''));
      enterCafeFinder();
    }
  }, [authReady, appUser]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError('');
    try {
      await signIn.reset();
      const {error} = await signIn.sso({
        strategy: 'oauth_google',
        redirectUrl: `${window.location.origin}/`,
        redirectCallbackUrl: `${window.location.origin}/?clerk_oauth=callback`,
      });
      if (error) {
        const msg = formatClerkError(error);
        setAuthError(msg);
        throw new Error(msg);
      }
    } catch (err) {
      const msg = formatClerkError(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, [signIn]);

  const signOut = useCallback(async () => {
    setAuthError('');
    try {
      await clerk.signOut();
      setSupabaseAuthBridge(null, null);
    } catch {
      setAuthError('Could not sign out right now.');
    }
  }, [clerk]);

  const resendVerificationEmail = useCallback(async (): Promise<boolean> => {
    setAuthError('');
    try {
      const primary = clerkUser?.primaryEmailAddress;
      if (!primary) return false;
      await primary.prepareVerification({strategy: 'email_code'});
      return true;
    } catch {
      try {
        const primary = clerkUser?.primaryEmailAddress;
        if (!primary) return false;
        await primary.prepareVerification({strategy: 'email_link', redirectUrl: window.location.href});
        return true;
      } catch {
        setAuthError('Please check your Clerk email settings or wait before requesting another verification email.');
        return false;
      }
    }
  }, [clerkUser]);

  const refreshVerificationStatus = useCallback(async (): Promise<boolean> => {
    setAuthError('');
    try {
      if (!clerkUser) return false;
      await clerkUser.reload();
      return clerkUser.primaryEmailAddress?.verification?.status === 'verified';
    } catch {
      setAuthError('Could not check verification status right now.');
      return false;
    }
  }, [clerkUser]);

  // Register bridge for the existing vanilla landing page login form (Clerk Core 3 API)
  useEffect(() => {
    registerClerkLandingBridge({
      authReady,
      isSignedIn: Boolean(appUser),
      signInWithEmail: async (email, password) => {
        await signIn.reset();
        const {error} = await signIn.password({
          identifier: email.trim(),
          password,
        });
        if (error) {
          throw new Error(formatClerkError(error));
        }
        if (signIn.status === 'complete') {
          await signIn.finalize({
            navigate: async () => {
              enterCafeFinder();
            },
          });
          return;
        }
        if (signIn.status === 'needs_second_factor' || signIn.status === 'needs_client_trust') {
          throw new Error('Additional verification is required on this account. Please try Continue with Google.');
        }
        throw new Error('Could not complete sign-in. Please check your credentials and try again.');
      },
      signUpWithEmail: async (email, password) => {
        await signUp.reset();
        const {error} = await signUp.password({
          emailAddress: email.trim(),
          password,
        });
        if (error) {
          throw new Error(formatClerkError(error));
        }
        if (signUp.status === 'complete') {
          await signUp.finalize({
            navigate: async () => {
              enterCafeFinder();
            },
          });
          return {needsVerificationCode: false};
        }
        const {error: sendErr} = await signUp.verifications.sendEmailCode();
        if (sendErr) {
          throw new Error(formatClerkError(sendErr));
        }
        return {needsVerificationCode: true};
      },
      verifySignUpCode: async (code) => {
        const {error} = await signUp.verifications.verifyEmailCode({code});
        if (error) {
          throw new Error(formatClerkError(error));
        }
        if (signUp.status === 'complete') {
          await signUp.finalize({
            navigate: async () => {
              enterCafeFinder();
            },
          });
          return;
        }
        throw new Error('Verification code was not accepted. Please check the code and try again.');
      },
      sendPasswordReset: async (email) => {
        const {error: createErr} = await signIn.create({identifier: email});
        if (createErr) {
          throw new Error(formatClerkError(createErr));
        }
        const {error} = await signIn.resetPasswordEmailCode.sendCode();
        if (error) {
          throw new Error(formatClerkError(error));
        }
      },
      completePasswordReset: async (code, newPassword) => {
        const {error: verifyErr} = await signIn.resetPasswordEmailCode.verifyCode({code});
        if (verifyErr) {
          throw new Error(formatClerkError(verifyErr));
        }
        const {error: submitErr} = await signIn.resetPasswordEmailCode.submitPassword({
          password: newPassword,
        });
        if (submitErr) {
          throw new Error(formatClerkError(submitErr));
        }
        if (signIn.status === 'complete') {
          await signIn.finalize({
            navigate: async () => {
              enterCafeFinder();
            },
          });
          return;
        }
        throw new Error('Could not complete password reset. Check your code and try again.');
      },
      signInWithGoogle,
    });
  }, [authReady, appUser, signIn, signUp, signInWithGoogle]);

  return (
    <AuthContext.Provider
      value={{
        user: appUser,
        emailVerified: Boolean(appUser?.emailVerified),
        authReady,
        authError,
        signInWithGoogle,
        signOut,
        resendVerificationEmail,
        refreshVerificationStatus,
      }}
    >
      <ClerkOAuthCallbackHandler />
      {children}
    </AuthContext.Provider>
  );
}

function UnconfiguredAuthProvider({children}: {children: React.ReactNode}) {
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    setSupabaseAuthBridge(null, null);
    registerClerkLandingBridge({
      authReady: true,
      isSignedIn: false,
      signInWithEmail: async () => {
        throw new Error('Add VITE_CLERK_PUBLISHABLE_KEY to your .env file to enable Clerk sign-in.');
      },
      signUpWithEmail: async () => {
        throw new Error('Add VITE_CLERK_PUBLISHABLE_KEY to your .env file to enable Clerk sign-up.');
      },
      verifySignUpCode: async () => {
        throw new Error('Add VITE_CLERK_PUBLISHABLE_KEY to your .env file to enable email verification.');
      },
      sendPasswordReset: async () => {
        throw new Error('Add VITE_CLERK_PUBLISHABLE_KEY to your .env file to enable password reset.');
      },
      completePasswordReset: async () => {
        throw new Error('Add VITE_CLERK_PUBLISHABLE_KEY to your .env file to enable password reset.');
      },
      signInWithGoogle: async () => {
        setAuthError('Add VITE_CLERK_PUBLISHABLE_KEY to your .env file to enable Google sign-in.');
        throw new Error('Add VITE_CLERK_PUBLISHABLE_KEY to your .env file to enable Google sign-in.');
      },
    });
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user: null,
        emailVerified: false,
        authReady: true,
        authError,
        signInWithGoogle: async () => {
          setAuthError('Add VITE_CLERK_PUBLISHABLE_KEY to your .env file to enable sign-in.');
        },
        signOut: async () => {},
        resendVerificationEmail: async () => false,
        refreshVerificationStatus: async () => false,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function AuthProvider({children}: {children: React.ReactNode}) {
  if (!isClerkConfigured) {
    return <UnconfiguredAuthProvider>{children}</UnconfiguredAuthProvider>;
  }
  return (
    <ClerkProvider publishableKey={CLERK_PUBLISHABLE_KEY}>
      <ClerkAuthBridge>{children}</ClerkAuthBridge>
    </ClerkProvider>
  );
}

export function useAppAuth() {
  return useContext(AuthContext);
}
