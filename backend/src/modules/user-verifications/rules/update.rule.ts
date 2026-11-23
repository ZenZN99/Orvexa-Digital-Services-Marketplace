import { defineSchema, Validator } from 'lykosjs'
import { UserVerificationStatus } from '../schemas/enums/user-verification.enum'

export const UpdateUserVerificationRule = defineSchema({
  status: Validator.enum(UserVerificationStatus).required(),
  rejectionReason: Validator.string(3, 500).nullable(),
})
