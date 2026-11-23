import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { UserProfilesController } from './user-profiles.controller'
import { UserProfilesRouter } from './user-profiles.route'
import { UserProfileSchema } from './schemas/user-profile.schema'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'

export class UserProfilesModule extends DIModule {
  override providers = [value(UserProfileSchema), UserActiveMiddleware]
  override controllers = [bind(UserProfilesController, UserProfileSchema)]
  override routers = [
    bind(UserProfilesRouter, Lykos, UserProfilesController, AuthMiddleware, UserActiveMiddleware),
  ]
  override auth = defineAuth({
    verifier: UserProfilesController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
