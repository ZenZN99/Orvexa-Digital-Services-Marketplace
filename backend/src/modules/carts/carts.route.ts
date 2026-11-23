import type { AuthMiddleware, Lykos } from 'lykosjs'
import { CartsController } from './carts.controller'
import type { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import type { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import { ProtectedMiddleware } from '../../config/middlewares/protected.middleware'

export class CartsRouter {
  constructor(
    private readonly app: Lykos,
    private readonly controller: CartsController,
    private readonly authMiddleware: AuthMiddleware,
    private readonly userActiveMiddleware: UserActiveMiddleware,
    private readonly rolesMiddleware: RolesMiddleware,
  ) {}

  register(): void {
    const protectedMiddleware = new ProtectedMiddleware(
      this.authMiddleware,
      this.userActiveMiddleware,
      this.rolesMiddleware,
    )
    // Protected routes

    this.app.group(
      '/api/carts',
      (auth) => {
          auth.GET('/me', this.controller.findMe),
          auth.POST('/:serviceId', this.controller.addItem),
          auth.DELETE('/:serviceId', this.controller.removeItem),
          auth.DELETE('/', this.controller.clearCart)
      },
      protectedMiddleware.client(),
    )
  }
}
