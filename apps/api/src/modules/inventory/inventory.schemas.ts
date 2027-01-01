import { z } from "zod";
import { organizationIdParamSchema } from "../organizations/organization.schemas.js";

export const inventoryLocationTypeSchema = z.enum(["service_van", "central_warehouse"]);

export const createInventoryLocationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  type: inventoryLocationTypeSchema,
});

export const addInventoryItemSchema = z.object({
  locationId: z.string().uuid(),
  partId: z.string().uuid(),
  quantity: z.number().int().positive(),
});

export const inventoryLocationIdParamSchema = organizationIdParamSchema.extend({
  locationId: z.string().uuid(),
});

export type CreateInventoryLocationInput = z.infer<typeof createInventoryLocationSchema>;
export type AddInventoryItemInput = z.infer<typeof addInventoryItemSchema>;

export const updateServiceVanDetailsSchema = z
  .object({
    expectedUpdatedAt: z.string().datetime(),
    vehicleModel: z.string().trim().min(1).max(120).nullable(),
    licensePlate: z.string().trim().min(1).max(32).nullable(),
    inspectionExpiresAt: z.string().date().nullable(),
    lastServiceAt: z.string().date().nullable(),
    lastServiceKm: z.number().int().min(0).max(2147483647).nullable(),
    serviceVanTools: z.array(z.string().trim().min(1).max(120)).max(100),
  })
  .strict();

export type UpdateServiceVanDetailsInput = z.infer<typeof updateServiceVanDetailsSchema>;
