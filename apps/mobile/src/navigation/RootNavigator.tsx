import { NavigationContainer, DefaultTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useAuth } from "../auth/AuthContext";
import { colors } from "../theme";
import type { RootStackParamList } from "./types";
import { LoginScreen } from "../screens/LoginScreen";
import { HomeScreen } from "../screens/HomeScreen";
import { CurrentTaskScreen } from "../screens/CurrentTaskScreen";
import { VisitScreen } from "../screens/VisitScreen";
import {
  RoleHomeScreen,
  RestrictedScreen,
  SectionScreen,
  sectionLabels,
} from "../screens/RoleScreens";
import { NewServiceCallScreen } from "../screens/NewServiceCallScreen";
import { canCreateMobileServiceCall, getMobileHome, getMobileSections } from "./mobile-access";
import { ActivityIndicator, StyleSheet, View } from "react-native";

const Stack = createNativeStackNavigator<RootStackParamList>();

const navTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.primary,
    background: colors.bg,
    card: colors.bgPanel,
    text: colors.text,
    border: colors.border,
    notification: colors.error,
  },
};

export function RootNavigator() {
  const { status, user } = useAuth();
  const home = getMobileHome(user);
  const sections = getMobileSections(user);

  if (status === "loading") {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator
        key={status + "-" + home}
        screenOptions={{
          headerStyle: { backgroundColor: colors.bgPanel },
          headerShadowVisible: false,
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: "800" },
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        {status === "authenticated" ? (
          <>
            {home === "technician" ? (
              <>
                <Stack.Screen name="Home" component={HomeScreen} options={{ title: "יום עבודה" }} />
                <Stack.Screen
                  name="CurrentTask"
                  component={CurrentTaskScreen}
                  options={{ title: "משימה נוכחית" }}
                />
                <Stack.Screen name="Visit" component={VisitScreen} options={{ title: "ביקור" }} />
              </>
            ) : home === "manager" ? (
              <Stack.Screen
                name="ManagerHome"
                component={RoleHomeScreen}
                options={{ title: "ניהול מערכת" }}
              />
            ) : home === "office" ? (
              <Stack.Screen
                name="OfficeHome"
                component={RoleHomeScreen}
                options={{ title: "ניהול משרד" }}
              />
            ) : (
              <Stack.Screen
                name="Restricted"
                component={RestrictedScreen}
                options={{ title: "גישה מוגבלת" }}
              />
            )}
            {canCreateMobileServiceCall(user) && (
              <Stack.Screen
                name="NewServiceCall"
                component={NewServiceCallScreen}
                options={{ title: "פתיחת קריאת שירות" }}
              />
            )}
            {sections.length > 0 && (
              <Stack.Screen
                name="Section"
                component={SectionScreen}
                options={({ route }) => ({ title: sectionLabels[route.params.section] })}
              />
            )}
          </>
        ) : (
          <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.bg,
  },
});
