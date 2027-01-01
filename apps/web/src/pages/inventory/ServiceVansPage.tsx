import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@amarok-one/ui";
import type { InventoryLocationDetail } from "@amarok-one/types";
import { useAuth } from "../../auth/useAuth";
import { usePermissions } from "../../auth/usePermissions";
import { ErrorState } from "../../components/ErrorState";
import { LoadingState } from "../../components/LoadingState";
import { useTranslation } from "../../i18n/useTranslation";
import { getApiErrorMessage } from "../../lib/auth-errors";
import {
  createInventoryLocationRequest,
  getInventoryOverviewRequest,
  updateServiceVanDetailsRequest,
} from "../../lib/inventory-api";

interface VanDetailsEditorProps {
  van: InventoryLocationDetail;
  onSaved: () => void;
}

function VanDetailsEditor({ van, onSaved }: VanDetailsEditorProps) {
  const { user, accessToken } = useAuth();
  const { t } = useTranslation();
  const [model, setModel] = useState(van.vehicleModel ?? "");
  const [plate, setPlate] = useState(van.licensePlate ?? "");
  const [inspection, setInspection] = useState(van.inspectionExpiresAt ?? "");
  const [serviceDate, setServiceDate] = useState(van.lastServiceAt ?? "");
  const [km, setKm] = useState(van.lastServiceKm?.toString() ?? "");
  const [tools, setTools] = useState((van.serviceVanTools ?? []).join("\n"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!user || !accessToken || saving) return;
    setSaving(true);
    setError(null);
    try {
      await updateServiceVanDetailsRequest(user.organization.id, van.id, accessToken, {
        expectedUpdatedAt: van.updatedAt,
        vehicleModel: model.trim() || null,
        licensePlate: plate.trim() || null,
        inspectionExpiresAt: inspection || null,
        lastServiceAt: serviceDate || null,
        lastServiceKm: km === "" ? null : Number(km),
        serviceVanTools: tools
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
      });
      onSaved();
    } catch (cause) {
      setError(getApiErrorMessage(cause, t("serviceVans", "saveError")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <details>
      <summary>{t("serviceVans", "edit")}</summary>
      <form className="customer-form__grid" onSubmit={(event) => void save(event)}>
        <label className="customer-form__field">
          <span>{t("serviceVans", "model")}</span>
          <input value={model} maxLength={120} onChange={(e) => setModel(e.target.value)} />
        </label>
        <label className="customer-form__field">
          <span>{t("serviceVans", "plate")}</span>
          <input
            dir="ltr"
            value={plate}
            maxLength={32}
            onChange={(e) => setPlate(e.target.value)}
          />
        </label>
        <label className="customer-form__field">
          <span>{t("serviceVans", "inspection")}</span>
          <input type="date" value={inspection} onChange={(e) => setInspection(e.target.value)} />
        </label>
        <label className="customer-form__field">
          <span>{t("serviceVans", "lastService")}</span>
          <input type="date" value={serviceDate} onChange={(e) => setServiceDate(e.target.value)} />
        </label>
        <label className="customer-form__field">
          <span>{t("serviceVans", "lastServiceKm")}</span>
          <input
            type="number"
            min={0}
            max={2147483647}
            step={1}
            value={km}
            onChange={(e) => setKm(e.target.value)}
          />
        </label>
        <label className="customer-form__field customer-form__field--wide">
          <span>{t("serviceVans", "tools")}</span>
          <textarea rows={5} value={tools} onChange={(e) => setTools(e.target.value)} />
          <small>{t("serviceVans", "toolsHint")}</small>
        </label>
        {error ? <p role="alert">{error}</p> : null}
        <div className="customer-form__actions customer-form__field--wide">
          <Button type="submit" disabled={saving}>
            {t("serviceVans", saving ? "saving" : "save")}
          </Button>
        </div>
      </form>
    </details>
  );
}

export function ServiceVansPage() {
  const { user, accessToken } = useAuth();
  const { hasAny, canAccessPath } = usePermissions();
  const { t } = useTranslation();
  const [vans, setVans] = useState<InventoryLocationDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const canWrite = hasAny("inventory:write");
  const reload = () => setReloadToken((value) => value + 1);

  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<void> {
      if (!user || !accessToken) return;
      setLoading(true);
      setError(null);
      try {
        const overview = await getInventoryOverviewRequest(user.organization.id, accessToken);
        if (!cancelled) setVans(overview.vans);
      } catch (cause) {
        if (!cancelled) setError(getApiErrorMessage(cause, t("serviceVans", "loadError")));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [accessToken, reloadToken, t, user]);

  async function addVan(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!user || !accessToken || adding || !canWrite) return;
    setAdding(true);
    setAddError(null);
    try {
      await createInventoryLocationRequest(user.organization.id, accessToken, {
        name: name.trim(),
        type: "service_van",
      });
      setName("");
      reload();
    } catch (cause) {
      setAddError(getApiErrorMessage(cause, t("serviceVans", "addError")));
    } finally {
      setAdding(false);
    }
  }

  if (loading || !user || !accessToken) {
    return <LoadingState message={t("serviceVans", "loading")} />;
  }
  if (error) return <ErrorState message={error} onRetry={reload} />;

  const unknown = t("serviceVans", "unknown");
  return (
    <div className="customers-page">
      <header className="customers-page__header">
        <div>
          <h2 className="customers-page__title">{t("serviceVans", "title")}</h2>
          <p className="customers-page__subtitle">{t("serviceVans", "subtitle")}</p>
        </div>
      </header>
      {canWrite ? (
        <form className="customer-form__section" onSubmit={(event) => void addVan(event)}>
          <label className="customer-form__field">
            <span>{t("serviceVans", "name")}</span>
            <input
              required
              minLength={2}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {addError ? <p role="alert">{addError}</p> : null}
          <Button type="submit" disabled={adding || name.trim().length < 2}>
            {t("serviceVans", adding ? "saving" : "add")}
          </Button>
        </form>
      ) : null}
      <div className="service-vans__actions">
        <Link to="/inventory">{t("serviceVans", "manageParts")}</Link>
        {canAccessPath("/technicians") ? (
          <Link to="/technicians">{t("serviceVans", "manageAssignments")}</Link>
        ) : null}
      </div>
      {vans.length === 0 ? <p role="status">{t("serviceVans", "empty")}</p> : null}
      <div className="service-vans__grid">
        {vans.map((van) => {
          const parts = van.items.filter((item) => item.quantity > 0);
          const tools = van.serviceVanTools ?? [];
          const assignedName = van.assignedUserName ?? t("serviceVans", "unassigned");
          const rows = [
            [t("serviceVans", "model"), van.vehicleModel ?? unknown],
            [t("serviceVans", "plate"), van.licensePlate ?? unknown],
            [t("serviceVans", "inspection"), van.inspectionExpiresAt ?? unknown],
            [t("serviceVans", "technician"), assignedName],
            [t("serviceVans", "lastService"), van.lastServiceAt ?? unknown],
            [t("serviceVans", "lastServiceKm"), van.lastServiceKm?.toLocaleString() ?? unknown],
          ];
          return (
            <article key={van.id} className="customer-detail-card service-vans__card">
              <h3>{van.name}</h3>
              <dl className="service-vans__details">
                {rows.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <details>
                <summary>
                  {t("serviceVans", "parts")} ({parts.length})
                </summary>
                {parts.length === 0 ? (
                  <p>{t("serviceVans", "noParts")}</p>
                ) : (
                  <ul>
                    {parts.map((item) => (
                      <li key={item.id}>
                        {item.part.name}
                        {item.part.partNumber ? ` (${item.part.partNumber})` : ""} × {item.quantity}
                      </li>
                    ))}
                  </ul>
                )}
              </details>
              <details>
                <summary>
                  {t("serviceVans", "tools")} ({tools.length})
                </summary>
                {tools.length === 0 ? (
                  <p>{t("serviceVans", "noTools")}</p>
                ) : (
                  <ul>
                    {tools.map((tool, index) => (
                      <li key={`${index}-${tool}`}>{tool}</li>
                    ))}
                  </ul>
                )}
              </details>
              {canWrite ? <VanDetailsEditor van={van} onSaved={reload} /> : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}
