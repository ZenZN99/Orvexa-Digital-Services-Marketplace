import { PlatformWalletsController } from './platform-wallets.controller'
import { ProtectedMiddleware } from '../../config/middlewares/protected.middleware'
import type { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import type { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import type { UserVerificationMiddleware } from '../../config/middlewares/user-verification.middleware'
import type { AuthMiddleware, Lykos } from 'lykosjs'

export class PlatformWalletsRouter {
  constructor(
    private readonly app: Lykos,
    private readonly controller: PlatformWalletsController,
    private readonly authMiddleware: AuthMiddleware,
    private readonly userActiveMiddleware: UserActiveMiddleware,
    private readonly userVerificationMiddleware: UserVerificationMiddleware,
    private readonly rolesMiddleware: RolesMiddleware,
  ) {}

  register(): void {
    const protectedMiddleware = new ProtectedMiddleware(
      this.authMiddleware,
      this.userActiveMiddleware,
      this.rolesMiddleware,
    )
    // Protected routes

    this.app.GET('/api/platform-wallets', this.controller.findBalance, protectedMiddleware.admin())

    this.app.POST(
      '/api/platform-wallets',
      this.controller.withdraw,
      protectedMiddleware.admin(),
      this.userVerificationMiddleware.middleware,
    )
  }
}
