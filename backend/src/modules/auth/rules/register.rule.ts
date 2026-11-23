import { Validator } from 'lykosjs';
import { UserRole } from '../../users/schemas/enums/users.enum';

export const RegisterRule = {
  firstName: Validator.string(3, 50).required(),
  lastName: Validator.string(3, 50).required(),
  email: Validator.string(3, 255).required().email(),
  password: Validator.string(8, 40).required(),
  role: Validator.enum(UserRole).required(),
};
