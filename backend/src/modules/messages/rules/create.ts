import { defineSchema, Validator } from 'lykosjs'

export const CreateMessageRule = defineSchema({
  content: Validator.string(1, 5000).trim().nullable(),
})
