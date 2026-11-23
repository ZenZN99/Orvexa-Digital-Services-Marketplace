import { defineSchema, Validator } from 'lykosjs'
import { ServiceStatus } from '../schemas/enums/service.enum'

export const UpdateServiceStatusRule = defineSchema({
  status: Validator.enum(ServiceStatus).required(),
  reason: Validator.text().nullable(),
})
