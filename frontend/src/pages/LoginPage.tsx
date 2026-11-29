import React, { useState } from "react";
import { AlertCircle, Eye, EyeOff, KeyRound, UserPlus } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { extractApiError } from "../services/client";
import type { OperatorRegisterInput } from "../types";
import { alarmAudio } from "../utils/alarmAudio";

export const LoginPage: React.FC = () => {
  const { login, register } = useAuth();
  const { notify } = useToast();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Returning user fields
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // New user registration fields
  const [regFullName, setRegFullName] = useState("");
  const [regUsername, setRegUsername] = useState("");
  const [regRole, setRegRole] =
    useState<OperatorRegisterInput["role"]>("Command Operations Analyst");
  const [regBadgeCode, setRegBadgeCode] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    alarmAudio.unlock();
    setFormError(null);
    if (!loginUsername.trim() || !loginPassword) {
      setFormError("Enter both username and password.");
      return;
    }
    setSubmitting(true);
    try {
      await login(loginUsername.trim(), loginPassword);
      notify({
        type: "success",
        title: "Operator Session Authenticated",
        message: `Signed in as ${loginUsername.trim()}.`,
      });
    } catch (err) {
      setFormError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    alarmAudio.unlock();
    setFormError(null);
    if (regFullName.trim().length < 3) {
      setFormError("Full name must be at least 3 characters.");
      return;
    }
    if (!/^[A-Za-z0-9._-]{3,64}$/.test(regUsername.trim())) {
      setFormError("Username must be 3–64 characters using letters, numbers, '.', '_', or '-'.");
      return;
    }
    if (regPassword.length < 6) {
      setFormError("Password must be at least 6 characters.");
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setFormError("Password and confirmation password do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await register({
        full_name: regFullName.trim(),
        username: regUsername.trim(),
        role: regRole,
        badge_code: regBadgeCode.trim() || undefined,
        password: regPassword,
      });
      notify({
        type: "success",
        title: "New Operator Account Registered",
        message: `Welcome, ${regFullName.trim()}. Session started.`,
      });
    } catch (err) {
      setFormError(extractApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemoCredentials = () => {
    setMode("login");
    setFormError(null);
    setLoginUsername("operator");
    setLoginPassword("sentinel2026");
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-sentinel-navy p-4">
      <div className="grid w-full max-w-4xl overflow-hidden rounded border border-sentinel-navy-secondary bg-white shadow-2xl md:grid-cols-12">
        {/* Left Official Command Identity Panel */}
        <div className="flex flex-col justify-between bg-sentinel-navy-secondary p-6 text-white md:col-span-5">
          <div>
            <div className="flex items-center gap-3 border-b border-white/15 pb-4">
              <img
                src="/drishti-logo.png"
                alt="Drishti Portal Logo"
                className="h-14 w-12 shrink-0 object-contain drop-shadow-[0_2px_10px_rgba(245,158,11,0.35)]"
              />
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold tracking-wider">DRISHTI PORTAL</span>
                  <span className="rounded border border-amber-400/50 bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
                    PROTOTYPE
                  </span>
                </div>
                <p className="text-[11px] text-slate-300">Aerial Crowd Vision Portal</p>
              </div>
            </div>

            <p className="mt-5 font-mono text-[11px] font-semibold tracking-wider text-blue-200">
              SEE THE SIGNAL. REVIEW THE CONTEXT. ACT WITH CONFIDENCE.
            </p>

            <div className="mt-5 space-y-3 text-xs text-slate-200">
              <div className="rounded border border-white/15 bg-sentinel-navy/60 p-3">
                <p className="font-semibold text-white">Human-in-the-Loop Governance</p>
                <p className="mt-1 leading-relaxed text-slate-300">
                  AI identifies observable conditions across authorized aerial footage. Human
                  operators review evidence and record accountable decisions.
                </p>
              </div>
              <div className="rounded border border-white/15 bg-sentinel-navy/60 p-3">
                <p className="font-semibold text-white">Accountable Operator Access</p>
                <p className="mt-1 leading-relaxed text-slate-300">
                  Returning operators sign in with registered credentials. New analysts may create
                  an operator profile; all logins and actions are recorded in the audit trail.
                </p>
              </div>
            </div>
          </div>

          <p className="mt-6 border-t border-white/15 pt-3 text-[10px] text-slate-300">
            Prototype for authorized video analysis. No facial recognition or biometric
            identification is performed.
          </p>
        </div>

        {/* Right Sign-In & Registration Form Panel */}
        <div className="p-6 md:col-span-7">
          {/* Tab Switcher */}
          <div className="mb-5 grid grid-cols-2 rounded border border-sentinel-border bg-sentinel-bg p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setFormError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded py-2 font-semibold transition-colors ${
                mode === "login"
                  ? "bg-sentinel-navy text-white"
                  : "text-sentinel-text hover:bg-white/60"
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Existing Operator Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setFormError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded py-2 font-semibold transition-colors ${
                mode === "register"
                  ? "bg-sentinel-navy text-white"
                  : "text-sentinel-text hover:bg-white/60"
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              New Operator Registration
            </button>
          </div>

          {formError && (
            <div className="mb-4 flex items-start gap-2 rounded border border-red-200 bg-red-50 p-3 text-xs text-sentinel-critical">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {mode === "login" ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-sentinel-navy">
                  Sign In to Command Portal
                </h2>
                <p className="text-xs text-sentinel-muted">
                  Authenticate with your registered operator username and password.
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-sentinel-text">
                  Operator Username *
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  placeholder="e.g., operator or r.nair"
                  className="w-full rounded border border-sentinel-border px-3 py-2 text-xs focus:border-sentinel-blue focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-sentinel-text">
                  Password *
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter operator password"
                    className="w-full rounded border border-sentinel-border px-3 py-2 pr-9 text-xs focus:border-sentinel-blue focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-2 text-sentinel-muted hover:text-sentinel-text"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded bg-sentinel-navy py-2.5 text-xs font-semibold text-white hover:bg-sentinel-navy-secondary disabled:opacity-60"
              >
                {submitting ? "Authenticating..." : "Sign In to Operations Portal"}
              </button>

              {/* Prototype Demo Helper */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-300 bg-amber-50 p-3 text-[11px] text-amber-900">
                <div>
                  <span className="font-mono font-bold">DEMO CREDENTIALS:</span>{" "}
                  <code>operator</code> / <code>sentinel2026</code>
                </div>
                <button
                  type="button"
                  onClick={fillDemoCredentials}
                  className="rounded border border-amber-400 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Fill Demo Operator
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-3">
              <div>
                <h2 className="text-base font-semibold text-sentinel-navy">
                  Register New Operator Account
                </h2>
                <p className="text-xs text-sentinel-muted">
                  Create an operator account persisted in the Drishti Portal database.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-sentinel-text">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={regFullName}
                    onChange={(e) => setRegFullName(e.target.value)}
                    placeholder="Inspector A. Deshmukh"
                    className="w-full rounded border border-sentinel-border px-3 py-1.5 text-xs focus:border-sentinel-blue focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-sentinel-text">
                    Username *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    placeholder="a.deshmukh"
                    className="w-full rounded border border-sentinel-border px-3 py-1.5 font-mono text-xs focus:border-sentinel-blue focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-sentinel-text">
                    Operational Role
                  </label>
                  <select
                    value={regRole}
                    onChange={(e) => setRegRole(e.target.value as OperatorRegisterInput["role"])}
                    className="w-full rounded border border-sentinel-border px-2.5 py-1.5 text-xs"
                  >
                    <option value="Command Operations Analyst">Command Operations Analyst</option>
                    <option value="Shift Commander">Shift Commander</option>
                    <option value="Geospatial Intelligence Officer">
                      Geospatial Intelligence Officer
                    </option>
                    <option value="Surveillance Reviewer">Surveillance Reviewer</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-sentinel-text">
                    Operator Badge ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={regBadgeCode}
                    onChange={(e) => setRegBadgeCode(e.target.value.toUpperCase())}
                    placeholder="Auto-assigned if blank"
                    className="w-full rounded border border-sentinel-border px-3 py-1.5 font-mono text-xs focus:border-sentinel-blue focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-sentinel-text">
                    Password (min 6 chars) *
                  </label>
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Create password"
                    className="w-full rounded border border-sentinel-border px-3 py-1.5 text-xs focus:border-sentinel-blue focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-sentinel-text">
                    Confirm Password *
                  </label>
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full rounded border border-sentinel-border px-3 py-1.5 text-xs focus:border-sentinel-blue focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-[11px] text-sentinel-muted">
                <input
                  type="checkbox"
                  checked={showPassword}
                  onChange={(e) => setShowPassword(e.target.checked)}
                  className="accent-sentinel-blue"
                />
                <span>Show password characters</span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded bg-sentinel-blue py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {submitting ? "Creating Account..." : "Create Operator Account & Sign In"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
