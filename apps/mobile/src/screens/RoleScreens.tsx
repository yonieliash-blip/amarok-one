import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp, NativeStackScreenProps } from "@react-navigation/native-stack";
import type { Customer, Equipment, ServiceCall, Task } from "@amarok-one/types";
import { useAuth } from "../auth/AuthContext";
import { apiRequest } from "../api/client";
import { Button, Card, ScreenSubtitle, ScreenTitle } from "../components/ui";
import { colors, spacing } from "../theme";
import { getMobileHome, getMobileSections, type MobileSection } from "../navigation/mobile-access";
import type { RootStackParamList } from "../navigation/types";

export const sectionLabels: Record<MobileSection, string> = {
  customers: "לקוחות",
  equipment: "ציוד",
  "service-calls": "קריאות שירות",
  tasks: "משימות",
  "document-cases": "תיקי מסמכים",
};

type Row = { id: string; title: string; detail: string };

type DocumentRow = {
  id: string;
  repairReportNumber: string;
  status: string;
  customer?: { name: string };
};

function detail(...values: (string | undefined)[]): string {
  return values.filter(Boolean).join(" · ");
}

const taskStatuses: Record<Task["status"], string> = {
  open: "פתוחה",
  in_progress: "בטיפול",
  waiting: "בהמתנה",
  completed: "הושלמה",
};

async function loadRows(
  section: MobileSection,
  organizationId: string,
  accessToken: string,
): Promise<{ rows: Row[]; total?: number }> {
  const base = "/organizations/" + encodeURIComponent(organizationId) + "/";
  const options = { accessToken };
  switch (section) {
    case "customers": {
      const res = await apiRequest<Customer[]>(base + "customers?pageSize=100", options);
      return {
        rows: res.data.map((x) => ({
          id: x.id,
          title: x.name,
          detail: detail(x.customerNumber, x.city),
        })),
        total: res.meta?.total,
      };
    }
    case "equipment": {
      const res = await apiRequest<Equipment[]>(base + "equipment?pageSize=100", options);
      return {
        rows: res.data.map((x) => ({
          id: x.id,
          title: x.name,
          detail: detail(x.internalNumber, x.manufacturer, x.model),
        })),
        total: res.meta?.total,
      };
    }
    case "service-calls": {
      const res = await apiRequest<ServiceCall[]>(base + "service-calls?pageSize=100", options);
      return {
        rows: res.data.map((x) => ({
          id: x.id,
          title: x.title,
          detail: detail(x.serviceCallNumber, x.customer?.name),
        })),
        total: res.meta?.total,
      };
    }
    case "tasks": {
      const res = await apiRequest<Task[]>(base + "tasks", options);
      return {
        rows: res.data.map((x) => ({
          id: x.id,
          title: x.title,
          detail: detail(taskStatuses[x.status], x.dueAt?.slice(0, 10)),
        })),
      };
    }
    case "document-cases": {
      const res = await apiRequest<DocumentRow[]>(base + "document-cases", options);
      return {
        rows: res.data.map((x) => ({
          id: x.id,
          title: x.customer?.name ?? "תיק מסמכים",
          detail: detail(x.repairReportNumber),
        })),
      };
    }
  }
}

export function RestrictedScreen() {
  const { logout } = useAuth();
  return (
    <View style={styles.container}>
      <ScreenTitle style={styles.rtl}>אין הרשאה לממשק זה</ScreenTitle>
      <ScreenSubtitle style={styles.rtl}>יש לפנות למנהל המערכת.</ScreenSubtitle>
      <Button label="יציאה" onPress={() => void logout()} />
    </View>
  );
}

export function RoleHomeScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, logout } = useAuth();
  const home = getMobileHome(user);
  if (home !== "manager" && home !== "office") return <RestrictedScreen />;

  return (
    <View style={styles.container}>
      <ScreenTitle style={styles.rtl}>{home === "manager" ? "ניהול מערכת" : "ניהול משרד"}</ScreenTitle>
      <ScreenSubtitle style={styles.rtl}>{user?.displayName}</ScreenSubtitle>
      <Card>
        {getMobileSections(user).map((section) => (
          <Button
            key={section}
            label={sectionLabels[section]}
            variant="secondary"
            onPress={() => navigation.navigate("Section", { section })}
          />
        ))}
      </Card>
      <Button label="יציאה" variant="secondary" onPress={() => void logout()} />
    </View>
  );
}

export function SectionScreen({
  route,
}: NativeStackScreenProps<RootStackParamList, "Section">) {
  const { user, accessToken } = useAuth();
  const { section } = route.params;
  const allowed = getMobileSections(user).includes(section);
  const organizationId = user?.organization.id;
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState<number>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [generation, setGeneration] = useState(0);

  const reload = useCallback(() => setGeneration((x) => x + 1), []);

  useEffect(() => {
    let cancelled = false;
    setRows([]);
    setTotal(undefined);
    setError(false);
    setLoading(true);
    if (!allowed || !organizationId || !accessToken) {
      setLoading(false);
      return;
    }

    void loadRows(section, organizationId, accessToken)
      .then((result) => {
        if (cancelled) return;
        setRows(result.rows);
        setTotal(result.total);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [allowed, organizationId, accessToken, section, generation]);

  if (!allowed) return <RestrictedScreen />;

  return (
    <View style={styles.container}>
      <ScreenTitle style={styles.rtl}>{sectionLabels[section]}</ScreenTitle>
      {loading ? (
        <ActivityIndicator color={colors.primary} />
      ) : error ? (
        <Card>
          <Text style={styles.rtl} accessibilityRole="alert">לא ניתן לטעון את הנתונים.</Text>
          <Button label="ניסיון חוזר" onPress={reload} />
        </Card>
      ) : (
        <>
          <ScreenSubtitle style={styles.rtl}>
            {total !== undefined && total > rows.length
              ? "מוצגות " + rows.length + " מתוך " + total + " רשומות"
              : rows.length + " רשומות"}
          </ScreenSubtitle>
          <FlatList
            data={rows}
            keyExtractor={(item) => item.id}
            refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}
            ListEmptyComponent={<Text style={styles.rtl}>אין רשומות להצגה</Text>}
            renderItem={({ item }) => (
              <View style={styles.row}>
                <Text style={styles.rowTitle}>{item.title}</Text>
                {!!item.detail && <Text style={styles.rtl}>{item.detail}</Text>}
              </View>
            )}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, padding: spacing.md, gap: spacing.md },
  rtl: { textAlign: "right", color: colors.text },
  row: {
    backgroundColor: colors.bgPanel,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  rowTitle: { color: colors.text, fontWeight: "700", fontSize: 16, textAlign: "right" },
});
