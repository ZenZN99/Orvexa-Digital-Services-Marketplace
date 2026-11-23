import type { Lykos, AuthMiddleware } from 'lykosjs'
import { OrdersController } from './orders.controller'
import type { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import type { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { ProtectedMiddleware } from '../../config/middlewares/protected.middleware'

export class OrdersRouter {
  constructor(
    private readonly app: Lykos,
    private readonly controller: OrdersController,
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
    // Protected Routes

    this.app.group('/api/orders', (auth) => {
      auth.POST('/', this.controller.create, protectedMiddleware.client())
      auth.GET('/', this.controller.findAll, protectedMiddleware.admin())
      auth.GET('/me', this.controller.findAll, protectedMiddleware.client())
      auth.GET('/:orderId', this.controller.findOne, protectedMiddleware.client())
      auth.DELETE('/:orderId', this.controller.delete, protectedMiddleware.client())
    })
  }
}
