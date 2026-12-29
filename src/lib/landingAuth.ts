type GmpWindow = Window & {
  __pauseHeroCanvas?: () => void;
  __resumeHeroCanvas?: () => void;
};

interface ClerkLandingBridge {
  authReady: boolean;
  isSignedIn: boolean;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<{needsVerificationCode: boolean}>;
  verifySignUpCode: (code: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  completePasswordReset: (code: string, newPassword: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
}

type FormMode = 'signin' | 'signup' | 'verify_signup' | 'reset_password';

let initialized = false;
let currentMode: FormMode = 'signin';
let activeView: 'landing' | 'finder' = 'landing';
let busy = false;
let clerkBridge: ClerkLandingBridge | null = null;

function setMsg(text: string, tone: 'neutral' | 'error' | 'ok' = 'neutral') {
  const msgEl = document.getElementById('msg');
  if (!msgEl) return;
  msgEl.textContent = text;
  if (tone === 'error') {
    msgEl.style.color = '#9E3A20';
  } else if (tone === 'ok') {
    msgEl.style.color = '#4F6F52';
  } else {
    msgEl.style.color = '#6B5444';
  }
}

function extractClerkErrorMessage(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'errors' in err) {
    const errors = (err as {errors?: Array<{longMessage?: string; message?: string}>}).errors;
    if (Array.isArray(errors) && errors[0]) {
      return errors[0].longMessage || errors[0].message || 'Authentication failed.';
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Could not complete authentication right now. Please try again.';
}

function ensureCodeInput(form: HTMLFormElement | null, passwordInput: HTMLInputElement | null): HTMLInputElement | null {
  if (!form) return null;
  let codeInput = document.getElementById('clerk-code') as HTMLInputElement | null;
  if (!codeInput) {
    codeInput = document.createElement('input');
    codeInput.type = 'text';
    codeInput.id = 'clerk-code';
    codeInput.inputMode = 'numeric';
    codeInput.autocomplete = 'one-time-code';
    codeInput.placeholder = '6-digit verification code';
    codeInput.setAttribute('aria-label', 'Verification code');
    codeInput.style.display = 'none';
    if (passwordInput?.parentNode) {
      passwordInput.parentNode.insertBefore(codeInput, passwordInput);
    } else {
      form.prepend(codeInput);
    }
  }
  return codeInput;
}

function syncModeUi() {
  const form = document.querySelector('#login form') as HTMLFormElement | null;
  const heading = document.querySelector('#login form h2');
  const subtitle = document.querySelector('#login form > div');
  const emailInput = document.getElementById('em') as HTMLInputElement | null;
  const passwordInput = document.getElementById('pw') as HTMLInputElement | null;
  const codeInput = ensureCodeInput(form, passwordInput);
  const submitBtn = document.querySelector('#login form .go') as HTMLButtonElement | null;
  const toggleBtn = document.getElementById('toggle-mode') as HTMLButtonElement | null;
  const forgotBtn = document.getElementById('forgot-pw') as HTMLButtonElement | null;
  const googleBtn = document.getElementById('google-signin') as HTMLButtonElement | null;
  const guestBtn = document.getElementById('guest') as HTMLButtonElement | null;

  if (heading) {
    heading.textContent =
      currentMode === 'signin'
        ? 'Enter the journal'
        : currentMode === 'signup'
          ? 'Create your journal'
          : currentMode === 'verify_signup'
            ? 'Verify your email'
            : 'Reset password';
  }
  if (subtitle) {
    subtitle.textContent =
      currentMode === 'verify_signup'
        ? 'Enter the 6-digit code sent to your email.'
        : currentMode === 'reset_password'
          ? 'Enter your reset code and choose a new password.'
          : 'Save your corners, cups and notes.';
  }
  if (emailInput) {
    emailInput.style.display = currentMode === 'signin' || currentMode === 'signup' ? '' : 'none';
  }
  if (codeInput) {
    codeInput.style.display =
      currentMode === 'verify_signup' || currentMode === 'reset_password' ? '' : 'none';
    codeInput.placeholder =
      currentMode === 'reset_password' ? 'Reset code from email' : '6-digit verification code';
  }
  if (passwordInput) {
    passwordInput.style.display = currentMode === 'verify_signup' ? 'none' : '';
    passwordInput.placeholder =
      currentMode === 'reset_password' ? 'New password (8+ characters)' : 'Password';
  }
  if (submitBtn) {
    if (busy) {
      submitBtn.textContent =
        currentMode === 'signin'
          ? 'Signing in...'
          : currentMode === 'signup'
            ? 'Creating account...'
            : currentMode === 'verify_signup'
              ? 'Verifying...'
              : 'Updating password...';
    } else {
      submitBtn.textContent =
        currentMode === 'signin'
          ? 'Continue to journal'
          : currentMode === 'signup'
            ? 'Create account'
            : currentMode === 'verify_signup'
              ? 'Verify & enter journal'
              : 'Save new password';
    }
    submitBtn.disabled = busy;
  }
  if (toggleBtn) {
    toggleBtn.textContent = currentMode === 'signin' ? 'Create account' : 'Back to sign in';
    toggleBtn.disabled = busy;
  }
  if (forgotBtn) {
    forgotBtn.style.display = currentMode === 'signin' ? '' : 'none';
    forgotBtn.disabled = busy;
  }
  if (googleBtn) {
    googleBtn.style.display = currentMode === 'signin' || currentMode === 'signup' ? '' : 'none';
    googleBtn.disabled = busy;
  }
  if (guestBtn) guestBtn.disabled = busy;
}

export function registerClerkLandingBridge(bridge: ClerkLandingBridge): void {
  clerkBridge = bridge;
  if (bridge.authReady && bridge.isSignedIn && activeView === 'landing') {
    busy = false;
    currentMode = 'signin';
    syncModeUi();
    setMsg('');
    enterCafeFinder();
  }
}

export function enterCafeFinder(): void {
  const shell = document.getElementById('landing-shell');
  const root = document.getElementById('root');
  if (!shell || !root) return;

  activeView = 'finder';
  (window as GmpWindow).__pauseHeroCanvas?.();
  shell.style.display = 'none';
  root.style.display = 'block';
  document.documentElement.classList.remove('on-landing');
  document.body.classList.remove('on-landing');
  window.scrollTo({top: 0, behavior: 'auto'});
  window.dispatchEvent(new CustomEvent('cafe-finder-entered'));
}

export function openLandingLogin(scrollToLogin = true): void {
  const shell = document.getElementById('landing-shell');
  const root = document.getElementById('root');
  if (!shell || !root) return;

  activeView = 'landing';
  currentMode = 'signin';
  root.style.display = 'none';
  shell.style.display = '';
  document.documentElement.classList.add('on-landing');
  document.body.classList.add('on-landing');
  setMsg('');
  const pwInput = document.getElementById('pw') as HTMLInputElement | null;
  if (pwInput) pwInput.value = '';
  const codeInput = document.getElementById('clerk-code') as HTMLInputElement | null;
  if (codeInput) codeInput.value = '';
  syncModeUi();
  (window as GmpWindow).__resumeHeroCanvas?.();

  if (scrollToLogin) {
    const loginEl = document.getElementById('login');
    window.requestAnimationFrame(() => {
      loginEl?.scrollIntoView({behavior: 'auto'});
    });
  } else {
    window.scrollTo({top: 0, behavior: 'auto'});
  }
}

export function initLandingAuthBridge(): void {
  if (initialized) return;
  initialized = true;

  const form = document.querySelector('#login form') as HTMLFormElement | null;
  const emailInput = document.getElementById('em') as HTMLInputElement | null;
  const passwordInput = document.getElementById('pw') as HTMLInputElement | null;
  const codeInput = ensureCodeInput(form, passwordInput);
  const toggleBtn = document.getElementById('toggle-mode') as HTMLButtonElement | null;
  const forgotBtn = document.getElementById('forgot-pw') as HTMLButtonElement | null;
  const googleBtn = document.getElementById('google-signin') as HTMLButtonElement | null;
  const guestBtn = document.getElementById('guest') as HTMLButtonElement | null;

  syncModeUi();

  toggleBtn?.addEventListener('click', () => {
    currentMode = currentMode === 'signin' ? 'signup' : 'signin';
    if (codeInput) codeInput.value = '';
    setMsg('');
    syncModeUi();
  });

  forgotBtn?.addEventListener('click', async () => {
    const email = emailInput?.value.trim() ?? '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setMsg('Enter a valid email address first, then click Forgot password.', 'error');
      emailInput?.focus();
      return;
    }
    if (!clerkBridge) {
      setMsg('Authentication is still loading. Please try again.', 'neutral');
      return;
    }
    busy = true;
    syncModeUi();
    setMsg('Sending password reset code...', 'neutral');
    try {
      await clerkBridge.sendPasswordReset(email);
      currentMode = 'reset_password';
      if (passwordInput) passwordInput.value = '';
      if (codeInput) {
        codeInput.value = '';
        codeInput.focus();
      }
      setMsg(`Reset code sent to ${email}. Enter it below with your new password.`, 'ok');
    } catch (err) {
      setMsg(extractClerkErrorMessage(err), 'error');
    } finally {
      busy = false;
      syncModeUi();
    }
  });

  googleBtn?.addEventListener('click', async () => {
    if (!clerkBridge) {
      setMsg('Authentication is still loading. Please try again.', 'neutral');
      return;
    }
    setMsg('Redirecting to Google sign-in...', 'neutral');
    try {
      await clerkBridge.signInWithGoogle();
    } catch (err) {
      setMsg(extractClerkErrorMessage(err), 'error');
    }
  });

  guestBtn?.addEventListener('click', () => {
    setMsg('');
    enterCafeFinder();
  });

  form?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!clerkBridge) {
      setMsg('Authentication is still loading. Please try again.', 'neutral');
      return;
    }

    if (currentMode === 'verify_signup') {
      const code = codeInput?.value.trim() ?? '';
      if (code.length < 4) {
        setMsg('Enter the verification code sent to your email.', 'error');
        codeInput?.focus();
        return;
      }
      busy = true;
      syncModeUi();
      setMsg('Verifying your email...', 'neutral');
      try {
        await clerkBridge.verifySignUpCode(code);
        setMsg('Verified! Opening your Cafe Journal...', 'ok');
        currentMode = 'signin';
        enterCafeFinder();
      } catch (err) {
        setMsg(extractClerkErrorMessage(err), 'error');
      } finally {
        busy = false;
        syncModeUi();
      }
      return;
    }

    if (currentMode === 'reset_password') {
      const code = codeInput?.value.trim() ?? '';
      const newPassword = passwordInput?.value ?? '';
      if (code.length < 4) {
        setMsg('Enter the reset code sent to your email.', 'error');
        codeInput?.focus();
        return;
      }
      if (newPassword.length < 8) {
        setMsg('Choose a new password of 8 or more characters.', 'error');
        passwordInput?.focus();
        return;
      }
      busy = true;
      syncModeUi();
      setMsg('Updating password...', 'neutral');
      try {
        await clerkBridge.completePasswordReset(code, newPassword);
        setMsg('Password updated! Opening your Cafe Journal...', 'ok');
        currentMode = 'signin';
        enterCafeFinder();
      } catch (err) {
        setMsg(extractClerkErrorMessage(err), 'error');
      } finally {
        busy = false;
        syncModeUi();
      }
      return;
    }

    const email = emailInput?.value.trim() ?? '';
    const password = passwordInput?.value ?? '';

    if (!email || !email.includes('@')) {
      setMsg('Please enter a valid email address.', 'error');
      emailInput?.focus();
      return;
    }
    if (password.length < 8) {
      setMsg('Enter a password of 8 or more characters.', 'error');
      passwordInput?.focus();
      return;
    }

    busy = true;
    syncModeUi();
    setMsg(
      currentMode === 'signin' ? 'Signing into your journal...' : 'Creating your journal account...',
      'neutral',
    );

    try {
      if (currentMode === 'signup') {
        const result = await clerkBridge.signUpWithEmail(email, password);
        if (result.needsVerificationCode) {
          currentMode = 'verify_signup';
          if (codeInput) {
            codeInput.value = '';
            codeInput.focus();
          }
          setMsg(`We sent a 6-digit code to ${email}. Enter it below to finish signing up.`, 'ok');
        } else {
          setMsg('Account created! Opening your Cafe Journal...', 'ok');
          enterCafeFinder();
        }
      } else {
        await clerkBridge.signInWithEmail(email, password);
        setMsg('');
        enterCafeFinder();
      }
    } catch (err) {
      setMsg(extractClerkErrorMessage(err), 'error');
    } finally {
      busy = false;
      syncModeUi();
    }
  });
}
