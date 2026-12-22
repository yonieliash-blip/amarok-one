import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { Customer, CustomerSite, Equipment, ServiceCall } from "@amarok-one/types";
import { useAuth } from "../auth/AuthContext";
import { apiRequest } from "../api/client";
import { getCurrentWorkDay } from "../api/attendance";
import { Button, Card, ScreenTitle } from "../components/ui";
import { canCreateMobileServiceCall } from "../navigation/mobile-access";
import type { RootStackParamList } from "../navigation/types";
import { buildMobileCall } from "../lib/service-call-create";
import { colors, spacing } from "../theme";

export function NewServiceCallScreen({
  navigation,
}: NativeStackScreenProps<RootStackParamList, "NewServiceCall">) {
  const { user, accessToken } = useAuth();
  const allowed = canCreateMobileServiceCall(user);
  const org = user?.organization.id;
  const base = org ? "/organizations/" + encodeURIComponent(org) : "";
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ text: "", page: 1, version: 0 });
  const [customers, setCustomers] = useState<{
    key: string;
    rows: Customer[];
    total: number;
    error?: boolean;
  }>();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [site, setSite] = useState<CustomerSite | null>(null);
  const [equipment, setEquipment] = useState<Equipment | null>(null);
  const [equipmentPage, setEquipmentPage] = useState(1);
  const [detail, setDetail] = useState<{
    key: string;
    sites: CustomerSite[];
    equipment: Equipment[];
    total: number;
    error?: boolean;
  }>();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [model, setModel] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<ServiceCall | null>(null);
  const savingRef = useRef(false);
  const customerKey = JSON.stringify([org, query]);
  const detailKey = JSON.stringify([org, customer?.id, equipmentPage]);
  const customerId = customer?.id;

  useEffect(() => {
    if (!allowed || !accessToken || !org || customerId) return;
    let cancelled = false;
    const path =
      base +
      "/customers?pageSize=30&page=" +
      query.page +
      "&search=" +
      encodeURIComponent(query.text);
    void apiRequest<Customer[]>(path, { accessToken })
      .then((r) => {
        if (!cancelled)
          setCustomers({ key: customerKey, rows: r.data, total: r.meta?.total ?? r.data.length });
      })
      .catch(() => {
        if (!cancelled) setCustomers({ key: customerKey, rows: [], total: 0, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [allowed, accessToken, org, base, customerId, query, customerKey]);

  useEffect(() => {
    if (!allowed || !accessToken || !org || !customerId) return;
    let cancelled = false;
    const options = { accessToken };
    void Promise.all([
      apiRequest<CustomerSite[]>(
        base + "/customers/" + encodeURIComponent(customerId) + "/sites",
        options,
      ),
      apiRequest<Equipment[]>(
        base +
          "/equipment?customerId=" +
          encodeURIComponent(customerId) +
          "&pageSize=30&page=" +
          equipmentPage,
        options,
      ),
    ])
      .then(([sites, items]) => {
        if (!cancelled)
          setDetail({
            key: detailKey,
            sites: sites.data,
            equipment: items.data,
            total: items.meta?.total ?? items.data.length,
          });
      })
      .catch(() => {
        if (!cancelled)
          setDetail({ key: detailKey, sites: [], equipment: [], total: 0, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [allowed, accessToken, org, base, customerId, equipmentPage, detailKey]);

  function selectCustomer(value: Customer | null) {
    setCustomer(value);
    setSite(null);
    setEquipment(null);
    setEquipmentPage(1);
    setModel("");
    setError("");
  }

  function selectEquipment(value: Equipment) {
    const current = detail?.key === detailKey ? detail : undefined;
    const matchingSite = value.customerSiteId
      ? current?.sites.find((x) => x.id === value.customerSiteId)
      : undefined;
    if (value.customerSiteId && !matchingSite) {
      setError("לא ניתן לאמת את אתר הציוד");
      return;
    }
    if (matchingSite) setSite(matchingSite);
    setEquipment(value);
    setModel("");
    setError("");
  }

  async function submit() {
    if (!allowed || !org || !accessToken || savingRef.current || created) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const payload = buildMobileCall({ customer, site, equipment, model, title, description });
      const day = await getCurrentWorkDay(org, accessToken);
      if (day?.status !== "ACTIVE" || day.endedAt)
        throw new Error("יש להתחיל יום עבודה לפני פתיחת קריאה");
      const result = await apiRequest<ServiceCall>(base + "/service-calls", {
        accessToken,
        method: "POST",
        body: JSON.stringify(payload),
      });
      setCreated(result.data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message + ". אם הבקשה כבר נשלחה, יש לבדוק את רשימת הקריאות לפני ניסיון נוסף."
          : "הפתיחה נכשלה",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (!allowed)
    return (
      <View style={styles.container}>
        <Text style={styles.rtl}>אין הרשאה לפתוח קריאת שירות.</Text>
      </View>
    );
  const customerList = customers?.key === customerKey ? customers : undefined;
  const related = detail?.key === detailKey ? detail : undefined;
  if (created)
    return (
      <View style={styles.container}>
        <ScreenTitle style={styles.rtl}>קריאת השירות נפתחה</ScreenTitle>
        <Text style={styles.rtl}>{created.serviceCallNumber}</Text>
        <Button label="חזרה לניהול" onPress={() => navigation.goBack()} />
      </View>
    );

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <ScreenTitle style={styles.rtl}>פתיחת שירות חדשה</ScreenTitle>
      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Card>
        <Text style={styles.label}>לקוח</Text>
        {customer ? (
          <>
            <Text style={styles.rtl}>{customer.name}</Text>
            <Button
              label="החלפת לקוח"
              variant="secondary"
              disabled={saving}
              onPress={() => selectCustomer(null)}
            />
          </>
        ) : (
          <>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="חיפוש לקוח"
              maxLength={128}
              style={styles.input}
            />
            <Button
              label="חיפוש"
              variant="secondary"
              onPress={() =>
                setQuery((q) => ({ text: search.trim(), page: 1, version: q.version + 1 }))
              }
            />
            {!customerList ? (
              <ActivityIndicator color={colors.primary} />
            ) : customerList.error ? (
              <Text style={styles.error}>טעינת הלקוחות נכשלה</Text>
            ) : (
              <>
                {customerList.rows.map((x) => (
                  <Button
                    key={x.id}
                    label={x.name + " · " + x.customerNumber}
                    variant="secondary"
                    onPress={() => selectCustomer(x)}
                  />
                ))}
                {customerList.rows.length === 0 && <Text style={styles.rtl}>לא נמצאו לקוחות</Text>}
                <View style={styles.pages}>
                  <Button
                    label="הקודם"
                    variant="secondary"
                    disabled={query.page <= 1}
                    onPress={() => setQuery((q) => ({ ...q, page: q.page - 1 }))}
                  />
                  <Button
                    label="הבא"
                    variant="secondary"
                    disabled={query.page * 30 >= customerList.total}
                    onPress={() => setQuery((q) => ({ ...q, page: q.page + 1 }))}
                  />
                </View>
              </>
            )}
          </>
        )}
      </Card>
      {customer && (
        <>
          <Card>
            <Text style={styles.label}>אתר עבודה וציוד</Text>
            {!related ? (
              <ActivityIndicator color={colors.primary} />
            ) : related.error ? (
              <Text style={styles.error}>לא ניתן לטעון אתרי עבודה וציוד. בחר לקוח מחדש.</Text>
            ) : (
              <>
                <Button
                  label={site ? "ללא אתר" : "ללא אתר ✓"}
                  variant="secondary"
                  disabled={saving}
                  onPress={() => {
                    setSite(null);
                    setEquipment(null);
                  }}
                />
                {related.sites.map((x) => (
                  <Button
                    key={x.id}
                    label={x.name + (site?.id === x.id ? " ✓" : "")}
                    variant="secondary"
                    disabled={saving}
                    onPress={() => {
                      setSite(x);
                      setEquipment(null);
                    }}
                  />
                ))}
                <Text style={styles.label}>ציוד קיים</Text>
                {related.equipment.map((x) => (
                  <Button
                    key={x.id}
                    label={x.name + (equipment?.id === x.id ? " ✓" : "")}
                    variant="secondary"
                    disabled={saving}
                    onPress={() => selectEquipment(x)}
                  />
                ))}
                <View style={styles.pages}>
                  <Button
                    label="הקודם"
                    variant="secondary"
                    disabled={equipmentPage <= 1 || saving}
                    onPress={() => setEquipmentPage((p) => p - 1)}
                  />
                  <Button
                    label="הבא"
                    variant="secondary"
                    disabled={equipmentPage * 30 >= related.total || saving}
                    onPress={() => setEquipmentPage((p) => p + 1)}
                  />
                </View>
                <Button
                  label="כלי שאינו ברשימת הציוד"
                  variant="secondary"
                  disabled={saving}
                  onPress={() => setEquipment(null)}
                />
                {!equipment && (
                  <TextInput
                    value={model}
                    onChangeText={setModel}
                    editable={!saving}
                    placeholder="דגם הכלי"
                    maxLength={128}
                    style={styles.input}
                  />
                )}
              </>
            )}
          </Card>
          <Card>
            <Text style={styles.label}>פרטי קריאה</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              editable={!saving}
              placeholder="כותרת התקלה"
              maxLength={256}
              style={styles.input}
            />
            <TextInput
              value={description}
              onChangeText={setDescription}
              editable={!saving}
              placeholder="תיאור התקלה"
              multiline
              maxLength={4000}
              style={[styles.input, { minHeight: 100, textAlignVertical: "top" }]}
            />
            <Button
              label="פתיחת קריאה"
              loading={saving}
              disabled={
                !related ||
                !!related.error ||
                title.trim().length < 2 ||
                (!equipment && model.trim().length < 2)
              }
              onPress={() =>
                Alert.alert("פתיחת קריאת שירות", "ליצור קריאה חדשה עבור הלקוח שנבחר?", [
                  { text: "ביטול", style: "cancel" },
                  { text: "פתיחה", onPress: () => void submit() },
                ])
              }
            />
          </Card>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: colors.bg, padding: spacing.md, gap: spacing.md, flexGrow: 1 },
  rtl: { color: colors.text, textAlign: "right" },
  label: { color: colors.text, fontWeight: "700", textAlign: "right" },
  input: {
    backgroundColor: colors.bgPanel,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: spacing.md,
    textAlign: "right",
    minHeight: 48,
    fontSize: 16,
  },
  error: { color: colors.error, textAlign: "right" },
  pages: { flexDirection: "row-reverse", justifyContent: "space-between", gap: spacing.sm },
});
