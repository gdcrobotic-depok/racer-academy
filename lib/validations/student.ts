import { z } from "zod";
import { pageSchema, uuidSchema } from "./common";

export const studentListQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  status: z.enum(["ACTIVE", "INACTIVE", "GRADUATED"]).optional().catch(undefined),
  page: pageSchema,
});

export const inviteGuardianSchema = z.object({ guardianId: uuidSchema });
