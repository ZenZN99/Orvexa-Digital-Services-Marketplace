import { defineSchema, Validator } from 'lykosjs'

export const UpdateUserProfileRule = defineSchema({
  bio: Validator.string(3, 254).nullable(),
})
