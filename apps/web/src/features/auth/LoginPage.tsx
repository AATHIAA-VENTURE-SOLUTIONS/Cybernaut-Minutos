import React, { useState } from 'react';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import { useAuth } from '../../app/AuthContext';
import { FormField, PasswordInput } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { useToast } from '../../app/ToastContext';

export function LoginPage() {
  const { login } = useAuth();
  const { pushToast } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);

  React.useEffect(() => {
    document.title = 'Sign In | Cybernaut Minutos';
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!e.currentTarget.checkValidity()) {
      const firstInvalid = e.currentTarget.querySelector(':invalid') as HTMLElement | null;
      firstInvalid?.focus();
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const result = await login(email, password, mfaRequired ? mfaCode : undefined);
      if (result.mfaRequired) {
        setMfaRequired(true);
        setSubmitting(false);
        return;
      }
      pushToast({ title: 'Signed in', description: 'Welcome to Cybernaut Minutos.', tone: 'success' });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to sign in right now.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!e.currentTarget.checkValidity()) return;
    await apiRequest('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: forgotEmail }),
    });
    setForgotSent(true);
    pushToast({
      title: 'Reset request submitted',
      description: 'Check with your administrator or mail delivery logs if an active account matches.',
      tone: 'info',
    });
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 py-12">
      <main className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-800 text-base font-bold text-white">
            CM
          </span>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Cybernaut Minutos</h1>
            <p className="text-sm text-slate-600">Centralized Project & Workforce Suite</p>
          </div>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} noValidate>
          <FormField
            label="Work Email"
            hint="Format: name@organization.domain"
            errorText="Enter a valid work email address."
            required
          >
            {(props) => (
              <input
                {...props}
                type="email"
                name="email"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="cm-input"
              />
            )}
          </FormField>

          <FormField label="Password" errorText="Password is required." required>
            {(props) => (
              <PasswordInput
                {...props}
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </FormField>

          {mfaRequired ? (
            <FormField
              label="Authenticator Code"
              hint="Enter the 6-digit TOTP code from your authenticator app."
              errorText="Enter a 6-digit numeric code."
              required
            >
              {(props) => (
                <input
                  {...props}
                  type="text"
                  name="mfaCode"
                  inputMode="numeric"
                  pattern="\d{6}"
                  autoComplete="one-time-code"
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  className="cm-input"
                />
              )}
            </FormField>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-indigo-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-900 disabled:opacity-60"
          >
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-600">
          <button
            type="button"
            onClick={() => {
              setForgotSent(false);
              setForgotEmail(email);
              setForgotOpen(true);
            }}
            className="font-medium text-indigo-800 hover:underline"
          >
            Forgot password?
          </button>
          <span className="inline-flex items-center gap-1 text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            Cookie Session + RBAC
          </span>
        </div>
      </main>

      <Modal open={forgotOpen} onClose={() => setForgotOpen(false)} title="Reset Password">
        {forgotSent ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-700">
              If an active account matches <strong>{forgotEmail}</strong>, a password reset token has been generated. Contact your administrator if you need assistance.
            </p>
            <button
              type="button"
              onClick={() => setForgotOpen(false)}
              className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
            >
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={handleForgotSubmit}>
            <FormField
              label="Account Email"
              hint="Enter the email registered on your organization account."
              errorText="Please enter a valid email address."
              required
            >
              {(props) => (
                <input
                  {...props}
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  className="cm-input"
                />
              )}
            </FormField>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setForgotOpen(false)}
                className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
              >
                Request Reset
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
