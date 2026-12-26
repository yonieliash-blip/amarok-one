import { useEffect, useState } from "react";
import { Button } from "@amarok-one/ui";
import { BrandLogo } from "../components/BrandLogo";
import { useTranslation } from "../i18n/useTranslation";
import { clearStoredSession, isApiRequestError } from "../lib/api-client";
import { completePasswordRecoveryRequest, requestPasswordRecovery } from "../lib/auth-api";

export function PasswordRecoveryPage() {
  const { t } = useTranslation();
  const [token] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
    }
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (token && password !== confirmation) {
      setError(t("auth", "passwordMismatch"));
      return;
    }
    setBusy(true);
    try {
      if (token) {
        await completePasswordRecoveryRequest(token, password);
        clearStoredSession();
        setPassword("");
        setConfirmation("");
      } else {
        await requestPasswordRecovery(email.trim());
      }
      setCompleted(true);
    } catch (failure) {
      if (isApiRequestError(failure) && failure.status === 503) {
        setError(t("auth", "recoveryUnavailable"));
      } else if (isApiRequestError(failure) && failure.status === 429) {
        setError(t("auth", "recoveryRateLimited"));
      } else {
        setError(t("auth", token ? "recoveryInvalid" : "recoveryFailed"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-page__panel">
        <div className="login-page__brand">
          <BrandLogo size="large" />
          <h1>{t("auth", token ? "newPassword" : "forgotPassword")}</h1>
        </div>
        {completed ? (
          <p role="status">{t("auth", token ? "recoveryComplete" : "recoveryRequested")}</p>
        ) : (
          <form className="login-form" onSubmit={(event) => void submit(event)}>
            {error && <p role="alert">{error}</p>}
            {token ? (
              <>
                <div className="login-form__field">
                  <label htmlFor="recovery-password">{t("auth", "newPassword")}</label>
                  <input
                    id="recovery-password"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                    required
                    disabled={busy}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <small>{t("auth", "recoveryPasswordHint")}</small>
                </div>
                <div className="login-form__field">
                  <label htmlFor="recovery-confirm">{t("auth", "confirmPassword")}</label>
                  <input
                    id="recovery-confirm"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                    required
                    disabled={busy}
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                  />
                </div>
              </>
            ) : (
              <div className="login-form__field">
                <label htmlFor="recovery-email">{t("auth", "email")}</label>
                <input
                  id="recovery-email"
                  type="email"
                  autoComplete="email"
                  maxLength={256}
                  dir="ltr"
                  required
                  disabled={busy}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </div>
            )}
            <Button variant="primary" type="submit" disabled={busy} className="login-form__submit">
              {busy
                ? t("common", "loading")
                : t("auth", token ? "savePassword" : "sendRecoveryLink")}
            </Button>
          </form>
        )}
        <p className="login-page__hint">
          <a href="/login">{t("auth", "backToLogin")}</a>
        </p>
        {token && !completed && (
          <p className="login-page__hint">
            <a href="/password-recovery">{t("auth", "sendRecoveryLink")}</a>
          </p>
        )}
      </div>
    </div>
  );
}
