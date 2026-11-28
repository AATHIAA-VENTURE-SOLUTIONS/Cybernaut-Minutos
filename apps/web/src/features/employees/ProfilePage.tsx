import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import { useAuth } from '../../app/AuthContext';
import { useToast } from '../../app/ToastContext';
import { AppShell } from '../../components/AppShell';
import { FormField, PasswordInput } from '../../components/FormField';

interface MeProfile {
  id: string;
  employeeCode: string;
  employmentType: string;
  employmentStatus: string;
  onboardingStatus: string;
  user: { fullName: string; email: string; timezone: string };
  department?: { name: string } | null;
  designation?: { title: string } | null;
  profile?: {
    phone?: string | null;
    address?: string | null;
    emergencyContact?: string | null;
    bio?: string | null;
    skills?: string[] | null;
  } | null;
  reportingTo: Array<{
    relationshipType: string;
    manager: { employeeCode: string; user: { fullName: string; email: string } };
  }>;
}

export function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const { pushToast } = useToast();
  const [profile, setProfile] = useState<MeProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [bio, setBio] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  useEffect(() => {
    apiRequest<MeProfile>('/employees/me')
      .then((res) => {
        setProfile(res);
        setFullName(res.user.fullName);
        setPhone(res.profile?.phone || '');
        setAddress(res.profile?.address || '');
        setEmergencyContact(res.profile?.emergencyContact || '');
        setBio(res.profile?.bio || '');
        setTimezone(res.user.timezone || 'UTC');
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  async function saveProfile(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/employees/me', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName,
          phone: phone || null,
          address: address || null,
          emergencyContact: emergencyContact || null,
          bio: bio || null,
          timezone,
        }),
      });
      await refreshUser();
      pushToast({ title: 'Profile updated', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to update profile',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      pushToast({ title: 'Password updated', tone: 'success' });
    } catch (err) {
      pushToast({
        title: 'Password update failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  async function startMfaSetup() {
    const res = await apiRequest<{ secret: string; otpauthUri: string }>('/auth/mfa/setup', {
      method: 'POST',
    });
    setMfaSetup(res);
  }

  async function toggleMfa(enable: boolean) {
    try {
      await apiRequest(enable ? '/auth/mfa/enable' : '/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({ code: mfaCode }),
      });
      setMfaCode('');
      setMfaSetup(null);
      await refreshUser();
      pushToast({
        title: enable ? 'MFA enabled' : 'MFA disabled',
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'MFA update failed',
        description: err instanceof ApiError ? err.message : undefined,
        tone: 'error',
      });
    }
  }

  return (
    <AppShell title="My Profile & Security">
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          Loading profile...
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="mb-4 text-lg font-semibold text-slate-900">Personal & Work Details</h2>
            {profile ? (
              <dl className="mb-6 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 text-xs">
                <div>
                  <dt className="text-slate-500">Employee ID</dt>
                  <dd className="font-semibold text-slate-900">{profile.employeeCode}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Department</dt>
                  <dd className="font-semibold text-slate-900">{profile.department?.name || 'Unassigned'}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Designation</dt>
                  <dd className="font-semibold text-slate-900">{profile.designation?.title || 'Unassigned'}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Reporting Manager</dt>
                  <dd className="font-semibold text-slate-900">
                    {profile.reportingTo[0]?.manager.user.fullName || 'None assigned'}
                  </dd>
                </div>
              </dl>
            ) : null}

            <form onSubmit={saveProfile}>
              <FormField label="Full Name" required>
                {(props) => (
                  <input
                    {...props}
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="cm-input"
                  />
                )}
              </FormField>
              <FormField label="Phone">
                {(props) => (
                  <input
                    {...props}
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="cm-input"
                  />
                )}
              </FormField>
              <FormField label="Address">
                {(props) => (
                  <textarea
                    {...props}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="cm-textarea"
                  />
                )}
              </FormField>
              <FormField label="Emergency Contact">
                {(props) => (
                  <input
                    {...props}
                    type="text"
                    value={emergencyContact}
                    onChange={(e) => setEmergencyContact(e.target.value)}
                    className="cm-input"
                  />
                )}
              </FormField>
              <FormField label="Timezone" hint="Used to convert UTC timestamps for display.">
                {(props) => (
                  <input
                    {...props}
                    type="text"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="cm-input"
                  />
                )}
              </FormField>
              <FormField label="Bio">
                {(props) => (
                  <textarea
                    {...props}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="cm-textarea"
                  />
                )}
              </FormField>
              <button
                type="submit"
                disabled={saving}
                className="min-h-11 rounded-lg bg-indigo-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-900 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save profile'}
              </button>
            </form>
          </section>

          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="mb-4 text-lg font-semibold text-slate-900">Change Password</h2>
              <form onSubmit={handleChangePassword}>
                <FormField label="Current Password" required>
                  {(props) => (
                    <PasswordInput
                      {...props}
                      required
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                    />
                  )}
                </FormField>
                <FormField
                  label="New Password"
                  hint="Minimum 8 characters with uppercase, lowercase, number, and symbol."
                  errorText="Password does not meet complexity requirements."
                  required
                >
                  {(props) => (
                    <PasswordInput
                      {...props}
                      required
                      minLength={8}
                      pattern="(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[\W_]).{8,}"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                  )}
                </FormField>
                <button
                  type="submit"
                  className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Update password
                </button>
              </form>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="mb-3 flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-indigo-700" aria-hidden="true" />
                <h2 className="text-lg font-semibold text-slate-900">Two-Factor Authentication (TOTP MFA)</h2>
              </div>
              <p className="mb-4 text-sm text-slate-600">
                Status: <strong>{user?.mfaEnabled ? 'Enabled' : 'Disabled'}</strong>
              </p>

              {!user?.mfaEnabled && !mfaSetup ? (
                <button
                  type="button"
                  onClick={() => void startMfaSetup()}
                  className="min-h-11 rounded-lg bg-indigo-800 px-4 py-2 text-sm font-semibold text-white"
                >
                  Set up authenticator MFA
                </button>
              ) : null}

              {mfaSetup ? (
                <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <p className="text-xs text-slate-700">
                    Add this secret key to your authenticator app: <code className="font-mono font-bold">{mfaSetup.secret}</code>
                  </p>
                  <FormField label="Verification Code" required>
                    {(props) => (
                      <input
                        {...props}
                        type="text"
                        inputMode="numeric"
                        pattern="\d{6}"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value)}
                        className="cm-input"
                      />
                    )}
                  </FormField>
                  <button
                    type="button"
                    onClick={() => void toggleMfa(true)}
                    className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white"
                  >
                    Verify & Enable MFA
                  </button>
                </div>
              ) : null}

              {user?.mfaEnabled ? (
                <div className="space-y-3">
                  <FormField label="Enter 6-digit code to disable MFA">
                    {(props) => (
                      <input
                        {...props}
                        type="text"
                        inputMode="numeric"
                        pattern="\d{6}"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value)}
                        className="cm-input"
                      />
                    )}
                  </FormField>
                  <button
                    type="button"
                    onClick={() => void toggleMfa(false)}
                    className="min-h-11 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm font-semibold text-red-800"
                  >
                    Disable MFA
                  </button>
                </div>
              ) : null}
            </section>
          </div>
        </div>
      )}
    </AppShell>
  );
}
