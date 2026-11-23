import { defineSchema, Validator } from 'lykosjs'

export const RechargeBalanceRule = defineSchema({
  amount: Validator.number(1, 5000).required(),
})
