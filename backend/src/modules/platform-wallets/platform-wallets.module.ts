import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { PlatformWalletsController } from './platform-wallets.controller'
import { PlatformWalletsRouter } from './platform-wallets.route'
import { PlatformWalletSchema } from './schemas/platform-wallet.schema'
import { UserSchema } from '../users/schemas/user.schema'
import { UserVerificationSchema } from '../user-verifications/schemas/user-verification.schema'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { UserVerificationMiddleware } from '../../config/middlewares/user-verification.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'

export class PlatformWalletsModule extends DIModule {
  override providers = [
    value(PlatformWalletSchema),
    value(UserSchema),
    value(UserVerificationSchema),
    UserActiveMiddleware,
    bind(UserVerificationMiddleware, UserVerificationSchema),
    RolesMiddleware,
  ]
  override controllers = [bind(PlatformWalletsController, PlatformWalletSchema, UserSchema)]
  override routers = [
    bind(
      PlatformWalletsRouter,
      Lykos,
      PlatformWalletsController,
      AuthMiddleware,
      UserActiveMiddleware,
      UserVerificationMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: PlatformWalletsController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
