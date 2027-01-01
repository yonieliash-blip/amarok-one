import { useEffect, useState } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "@amarok-one/ui/styles.css";
import { AuthProvider } from "./auth/AuthProvider";
import { PermissionRoute, ProtectedRoute, PublicRoute, RootRedirect } from "./auth/ProtectedRoute";
import { AppLayout } from "./layout/AppLayout";
import {
  AccountingDashboardPage,
  ExecutiveDashboardPage,
  ManagementDashboardPage,
  ReadOnlyDashboardPage,
  ServiceDashboardPage,
  WarehouseDashboardPage,
} from "./pages/dashboard/dashboard-routes";
import { HomePage } from "./pages/HomePage";
import { LoginPage } from "./pages/LoginPage";
import { PasswordRecoveryPage } from "./pages/PasswordRecoveryPage";
import { ModulePlaceholderPage } from "./pages/ModulePlaceholderPage";
import { UnauthorizedPage } from "./pages/UnauthorizedPage";
import { MyServiceCallsPage } from "./pages/my/MyServiceCallsPage";
import { MyEquipmentPage } from "./pages/my/MyEquipmentPage";
import { MySchedulePage } from "./pages/my/MySchedulePage";
import { ServiceCallDetailPage } from "./pages/service-calls/ServiceCallDetailPage";
import { ServiceCallFormPage } from "./pages/service-calls/ServiceCallFormPage";
import { ServiceCallsListPage } from "./pages/service-calls/ServiceCallsListPage";
import { EquipmentDetailPage } from "./pages/equipment/EquipmentDetailPage";
import { EquipmentFormPage } from "./pages/equipment/EquipmentFormPage";
import { EquipmentListPage } from "./pages/equipment/EquipmentListPage";
import { InventoryPage } from "./pages/inventory/InventoryPage";
import { ServiceVansPage } from "./pages/inventory/ServiceVansPage";
import { PartsCatalogPage } from "./pages/parts/PartsCatalogPage";
import { CustomerDetailPage } from "./pages/customers/CustomerDetailPage";
import { CustomerFormPage } from "./pages/customers/CustomerFormPage";
import { CustomersListPage } from "./pages/customers/CustomersListPage";
import { MemberAccessPage } from "./pages/administration/MemberAccessPage";
import { TechniciansListPage } from "./pages/technicians/TechniciansListPage";
import { AttendanceReportPage } from "./pages/reports/AttendanceReportPage";
import { WebSplashScreen } from "./components/WebSplashScreen";
import { TasksPage } from "./pages/tasks/TasksPage";
import { DispatchBoardPage } from "./pages/calendar/DispatchBoardPage";
import { MessagesPage } from "./pages/messages/MessagesPage";
import { InspirationPage } from "./pages/administration/InspirationPage";
import { DocumentCasesPage } from "./pages/document-cases/DocumentCasesPage";

export function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [isSplashLogoLoaded, setIsSplashLogoLoaded] = useState(false);

  useEffect(() => {
    const timeoutId = window.setTimeout(
      () => setShowSplash(false),
      isSplashLogoLoaded ? 900 : 3000,
    );

    return () => window.clearTimeout(timeoutId);
  }, [isSplashLogoLoaded]);

  if (showSplash) {
    return <WebSplashScreen onLogoLoad={() => setIsSplashLogoLoaded(true)} />;
  }

  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/password-recovery" element={<PasswordRecoveryPage />} />
          <Route element={<PublicRoute />}>
            <Route path="/login" element={<LoginPage />} />
          </Route>

          <Route element={<ProtectedRoute />}>
            <Route path="/unauthorized" element={<UnauthorizedPage />} />

            <Route element={<PermissionRoute />}>
              <Route element={<AppLayout />}>
                <Route index element={<HomePage />} />
                <Route path="dashboard/management" element={<ManagementDashboardPage />} />
                <Route path="dashboard/executive" element={<ExecutiveDashboardPage />} />
                <Route path="dashboard/service" element={<ServiceDashboardPage />} />
                <Route path="dashboard/warehouse" element={<WarehouseDashboardPage />} />
                <Route path="dashboard/accounting" element={<AccountingDashboardPage />} />
                <Route path="dashboard/read-only" element={<ReadOnlyDashboardPage />} />
                <Route path="customers" element={<CustomersListPage />} />
                <Route path="customers/new" element={<CustomerFormPage />} />
                <Route path="customers/:customerId" element={<CustomerDetailPage />} />
                <Route path="customers/:customerId/edit" element={<CustomerFormPage />} />
                <Route path="equipment" element={<EquipmentListPage />} />
                <Route path="equipment/new" element={<EquipmentFormPage />} />
                <Route path="equipment/:equipmentId" element={<EquipmentDetailPage />} />
                <Route path="equipment/:equipmentId/edit" element={<EquipmentFormPage />} />
                <Route path="service-calls" element={<ServiceCallsListPage />} />
                <Route path="service-calls/new" element={<ServiceCallFormPage />} />
                <Route path="service-calls/:serviceCallId" element={<ServiceCallDetailPage />} />
                <Route path="service-calls/:serviceCallId/edit" element={<ServiceCallFormPage />} />
                <Route path="my/service-calls" element={<MyServiceCallsPage />} />
                <Route path="my/equipment" element={<MyEquipmentPage />} />
                <Route path="my/schedule" element={<MySchedulePage />} />
                <Route path="technicians" element={<TechniciansListPage />} />
                <Route path="calendar" element={<DispatchBoardPage />} />
                <Route path="inventory" element={<InventoryPage />} />
                <Route path="service-vans" element={<ServiceVansPage />} />
                <Route
                  path="purchase-orders"
                  element={<ModulePlaceholderPage titleKey="purchaseOrders" />}
                />
                <Route path="parts" element={<PartsCatalogPage />} />
                <Route path="tasks" element={<TasksPage />} />
                <Route path="document-cases" element={<DocumentCasesPage />} />
                <Route path="messages" element={<MessagesPage />} />
                <Route
                  path="accounting"
                  element={<ModulePlaceholderPage titleKey="accounting" />}
                />
                <Route
                  path="green-invoice-queries"
                  element={<ModulePlaceholderPage titleKey="greenInvoiceQueries" />}
                />
                <Route path="reports" element={<AttendanceReportPage />} />
                <Route path="administration/member-access" element={<MemberAccessPage />} />
                <Route path="administration/inspiration" element={<InspirationPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<RootRedirect />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
