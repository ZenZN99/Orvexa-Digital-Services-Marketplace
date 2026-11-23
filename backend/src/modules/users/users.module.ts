import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { UsersController } from './users.controller'
import { UsersRouter } from './users.route'
import { UsersService } from './users.service'
import { UserSchema } from './schemas/user.schema'
import { UserProfileSchema } from '../user-profiles/schemas/user-profile.schema'
import { UserVerificationSchema } from '../user-verifications/schemas/user-verification.schema'
import { NotificationsModule } from '../notifications/notifications.module'
import { NotificationsService } from '../notifications/notifications.service'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'

export class UsersModule extends DIModule {
  override imports = [NotificationsModule]
  override providers = [
    value(UserSchema),
    value(UserProfileSchema),
    value(UserVerificationSchema),
    bind(UsersService, UserSchema, UserProfileSchema, UserVerificationSchema, NotificationsService),
    UserActiveMiddleware,
    RolesMiddleware,
  ]
  override controllers = [bind(UsersController, UsersService)]
  override routers = [
    bind(
      UsersRouter,
      Lykos,
      UsersController,
      AuthMiddleware,
      UserActiveMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: UsersController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
