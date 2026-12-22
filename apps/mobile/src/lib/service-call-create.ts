import type { Customer, CustomerSite, Equipment } from "@amarok-one/types";

export interface MobileCallInput {
  customer: Customer | null;
  site: CustomerSite | null;
  equipment: Equipment | null;
  model: string;
  title: string;
  description: string;
}

export function buildMobileCall(input: MobileCallInput) {
  const { customer, site, equipment } = input;
  const title = input.title.trim();
  const description = input.description.trim();
  const model = input.model.trim();
  if (!customer || title.length < 2 || title.length > 256 || description.length > 4000) {
    throw new Error("בחר לקוח והזן כותרת תקינה");
  }
  if (site && site.customerId !== customer.id) throw new Error("אתר העבודה אינו שייך ללקוח");
  if (
    equipment &&
    (equipment.customerId !== customer.id ||
      (equipment.customerSiteId && equipment.customerSiteId !== site?.id))
  ) {
    throw new Error("הציוד אינו מתאים ללקוח או לאתר");
  }
  if (!equipment && (model.length < 2 || model.length > 128))
    throw new Error("בחר ציוד קיים או הזן דגם");
  return {
    title,
    customerId: customer.id,
    ...(description ? { description } : {}),
    ...(site ? { customerSiteId: site.id } : {}),
    ...(equipment ? { equipmentId: equipment.id } : { equipmentModel: model }),
  };
}
