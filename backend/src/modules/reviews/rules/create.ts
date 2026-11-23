import { defineSchema, Validator } from 'lykosjs'

export const CreateReviewRule = defineSchema({
  rating: Validator.number(1, 5).required(),
  comment: Validator.string(10, 200).nullable(),
})
