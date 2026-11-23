import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { UserVerificationsController } from './user-verifications.controller'
import { UserVerificationsRouter } from './user-verifications.route'
import { UserVerificationsService } from './user-verifications.service'
import { UserVerificationSchema } from './schemas/user-verification.schema'
import { UserSchema } from '../users/schemas/user.schema'
import { NotificationsModule } from '../notifications/notifications.module'
import { NotificationsService } from '../notifications/notifications.service'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'

export class UserVerificationsModule extends DIModule {
  override imports = [NotificationsModule]
  override providers = [
    value(UserVerificationSchema),
    value(UserSchema),
    bind(UserVerificationsService, UserVerificationSchema, UserSchema, NotificationsService),
    UserActiveMiddleware,
    RolesMiddleware,
  ]
  override controllers = [bind(UserVerificationsController, UserVerificationsService)]
  override routers = [
    bind(
      UserVerificationsRouter,
      Lykos,
      UserVerificationsController,
      AuthMiddleware,
      UserActiveMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: UserVerificationsController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
