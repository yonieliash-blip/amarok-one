import type { MobileSection } from "./mobile-access";

export type RootStackParamList = {
  Login: undefined;
  Home: undefined;
  CurrentTask: undefined;
  Visit: { serviceCallId: string; title: string };
  ManagerHome: undefined;
  NewServiceCall: undefined;
  OfficeHome: undefined;
  Section: { section: MobileSection };
  Restricted: undefined;
};
