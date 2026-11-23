import type { Lykos, AuthMiddleware } from 'lykosjs'
import { PaymentsController } from './payments.controller'
import type { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import type { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import { ProtectedMiddleware } from '../../config/middlewares/protected.middleware'
import type { UserVerificationMiddleware } from '../../config/middlewares/user-verification.middleware'

export class PaymentsRouter {
  constructor(
    private readonly app: Lykos,
    private readonly controller: PaymentsController,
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
    this.app.group(
      '/api/payments',
      (auth) => {
        auth.POST('/:orderId', this.controller.pay, protectedMiddleware.client())
        auth.GET(
          '/',
          this.controller.findAll,
          protectedMiddleware.admin(),
          this.userActiveMiddleware.middleware,
        )
        auth.GET('/me', this.controller.findMe, protectedMiddleware.client())
        auth.GET('/:paymentId', this.controller.findOne, protectedMiddleware.client())

        auth.PATCH(
          '/recharge-balance',
          this.controller.rechargeBalance,
          protectedMiddleware.client(),
        )
      },
      this.userVerificationMiddleware.middleware,
    )
  }
}
