import { defineSchema, Validator } from 'lykosjs';

export const LoginRule = defineSchema({
  email: Validator.string(3, 255).required().email(),
  password: Validator.string(8, 40).required(),
});
