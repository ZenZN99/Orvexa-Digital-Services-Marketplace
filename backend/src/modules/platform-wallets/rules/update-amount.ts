import { defineSchema, Validator } from 'lykosjs'

export const UpdateAmountRule = defineSchema({
  amount: Validator.number(1, 5000).required(),
})
