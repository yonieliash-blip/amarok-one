import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import type {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from "@react-navigation/native-stack";
import type { Customer, Equipment, ServiceCall, Task } from "@amarok-one/types";
import { useAuth } from "../auth/AuthContext";
import { apiRequest } from "../api/client";
import { Button, Card, ScreenSubtitle, ScreenTitle } from "../components/ui";
import { colors, spacing } from "../theme";
import {
  canUpdateOwnTask,
  getMobileHome,
  getMobileSections,
  type MobileSection,
} from "../navigation/mobile-access";
import type { RootStackParamList } from "../navigation/types";

export const sectionLabels: Record<MobileSection, string> = {
  customers: "לקוחות",
  equipment: "ציוד",
  "service-calls": "קריאות שירות",
  tasks: "משימות",
  "document-cases": "תיקי מסמכים",
};

type Row = {
  id: string;
  title: string;
  detail: string;
  task?: Pick<Task, "assignedToId" | "status">;
};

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
  page: number,
): Promise<{ rows: Row[]; total?: number }> {
  const base = "/organizations/" + encodeURIComponent(organizationId) + "/";
  const options = { accessToken };
  const query = "?pageSize=100&page=" + page;
  switch (section) {
    case "customers": {
      const res = await apiRequest<Customer[]>(base + "customers" + query, options);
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
      const res = await apiRequest<Equipment[]>(base + "equipment" + query, options);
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
      const res = await apiRequest<ServiceCall[]>(base + "service-calls" + query, options);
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
          task: { assignedToId: x.assignedToId, status: x.status },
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
      <ScreenTitle style={styles.rtl}>
        {home === "manager" ? "ניהול מערכת" : "ניהול משרד"}
      </ScreenTitle>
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

export function SectionScreen({ route }: NativeStackScreenProps<RootStackParamList, "Section">) {
  const { user, accessToken } = useAuth();
  const { section } = route.params;
  const allowed = getMobileSections(user).includes(section);
  const organizationId = user?.organization.id;
  const [result, setResult] = useState<{
    key: string;
    rows: Row[];
    total?: number;
    error: boolean;
  }>();
  const [generation, setGeneration] = useState(0);
  const [page, setPage] = useState(1);
  const [saving, setSaving] = useState<string | null>(null);
  const [actionError, setActionError] = useState(false);
  const savingRef = useRef(false);

  const reload = useCallback(() => setGeneration((x) => x + 1), []);

  const requestKey = JSON.stringify([user?.id, organizationId, section, generation, page]);
  const current = result?.key === requestKey ? result : undefined;
  const rows = current?.rows ?? [];
  const total = current?.total;
  const loading = allowed && !!organizationId && !!accessToken && !current;
  const error = current?.error ?? !accessToken;

  useEffect(() => {
    if (!allowed || !organizationId || !accessToken) return;
    let cancelled = false;
    void loadRows(section, organizationId, accessToken, page)
      .then((data) => {
        if (!cancelled) setResult({ key: requestKey, ...data, error: false });
      })
      .catch(() => {
        if (!cancelled) setResult({ key: requestKey, rows: [], error: true });
      });

    return () => {
      cancelled = true;
    };
  }, [allowed, organizationId, accessToken, section, page, requestKey]);

  async function updateTask(row: Row, status: "in_progress" | "completed") {
    if (
      savingRef.current ||
      section !== "tasks" ||
      !row.task ||
      !canUpdateOwnTask(user, row.task) ||
      !organizationId ||
      !accessToken
    )
      return;
    savingRef.current = true;
    setSaving(row.id);
    setActionError(false);
    try {
      await apiRequest<Task>(
        "/organizations/" +
          encodeURIComponent(organizationId) +
          "/tasks/" +
          encodeURIComponent(row.id),
        {
          method: "PATCH",
          accessToken,
          body: JSON.stringify({ status }),
        },
      );
      reload();
    } catch {
      setActionError(true);
    } finally {
      savingRef.current = false;
      setSaving(null);
    }
  }

  function confirmComplete(row: Row) {
    Alert.alert("השלמת משימה", "המשימה תועבר לארכיון לאחר השלמתה.", [
      { text: "ביטול", style: "cancel" },
      { text: "השלמה", onPress: () => void updateTask(row, "completed") },
    ]);
  }

  if (!allowed) return <RestrictedScreen />;

  return (
    <View style={styles.container}>
      <ScreenTitle style={styles.rtl}>{sectionLabels[section]}</ScreenTitle>
      {actionError ? (
        <Text style={styles.rtl} accessibilityRole="alert">
          עדכון המשימה נכשל. יש לנסות שוב.
        </Text>
      ) : null}
      {loading ? (
        <ActivityIndicator color={colors.primary} />
      ) : error ? (
        <Card>
          <Text style={styles.rtl} accessibilityRole="alert">
            לא ניתן לטעון את הנתונים.
          </Text>
          <Button label="ניסיון חוזר" onPress={reload} />
        </Card>
      ) : (
        <>
          <ScreenSubtitle style={styles.rtl}>
            {total !== undefined && total > rows.length
              ? "עמוד " + page + " · " + total + " רשומות בסך הכול"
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
                {item.task && canUpdateOwnTask(user, item.task) ? (
                  <>
                    {item.task.status !== "in_progress" ? (
                      <Button
                        label="תחילת טיפול"
                        variant="secondary"
                        disabled={saving !== null}
                        onPress={() => void updateTask(item, "in_progress")}
                      />
                    ) : null}
                    <Button
                      label={saving === item.id ? "מעדכן…" : "השלמת משימה"}
                      disabled={saving !== null}
                      onPress={() => confirmComplete(item)}
                    />
                  </>
                ) : null}
              </View>
            )}
          />
          {total !== undefined && total > 100 ? (
            <View style={styles.pagination}>
              <Button
                label="הקודם"
                variant="secondary"
                disabled={page <= 1}
                onPress={() => setPage((p) => p - 1)}
              />
              <Button
                label="הבא"
                variant="secondary"
                disabled={page * 100 >= total}
                onPress={() => setPage((p) => p + 1)}
              />
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, padding: spacing.md, gap: spacing.md },
  rtl: { textAlign: "right", color: colors.text },
  pagination: { flexDirection: "row-reverse", justifyContent: "space-between", gap: spacing.sm },
  row: {
    backgroundColor: colors.bgPanel,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  rowTitle: { color: colors.text, fontWeight: "700", fontSize: 16, textAlign: "right" },
});
