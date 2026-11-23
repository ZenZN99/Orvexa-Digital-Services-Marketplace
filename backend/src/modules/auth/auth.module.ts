import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { AuthController } from './auth.controller'
import { AuthRouter } from './auth.route'
import { AuthService } from './auth.service'
import { UserSchema } from '../users/schemas/user.schema'
import { UserProfileSchema } from '../user-profiles/schemas/user-profile.schema'
import { FreelancerSchema } from '../freelancers/schemas/freelancer.schema'
import { UserVerificationSchema } from '../user-verifications/schemas/user-verification.schema'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'

export class AuthModule extends DIModule {
  override providers = [
    value(UserSchema),
    value(UserProfileSchema),
    value(FreelancerSchema),
    value(UserVerificationSchema),
    bind(AuthService, UserSchema, UserProfileSchema, FreelancerSchema, UserVerificationSchema),
    UserActiveMiddleware,
  ]
  override controllers = [bind(AuthController, AuthService)]
  override routers = [bind(AuthRouter, Lykos, AuthController, AuthMiddleware, UserActiveMiddleware)]
  override auth = defineAuth({
    verifier: AuthController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
