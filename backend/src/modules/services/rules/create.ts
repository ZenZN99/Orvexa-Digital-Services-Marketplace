import { defineSchema, Validator } from 'lykosjs'
import { ServiceCategory } from '../schemas/enums/service.enum'

export const CreateServiceRule = defineSchema({
  category: Validator.enum(ServiceCategory).required(),
  title: Validator.string(10, 150).required(),
  description: Validator.string(50, 5000).required(),
  features: Validator.array(1, 10).required(),
  keywords: Validator.array(1, 10).required(),
  price: Validator.number(1, Number.MAX_SAFE_INTEGER).required(),
  deliveryDays: Validator.number(1, 90).required(),
})
