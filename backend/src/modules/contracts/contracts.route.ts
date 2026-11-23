import type { AuthMiddleware, Lykos } from 'lykosjs'
import { ContractsController } from './contracts.controller'
import type { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import type { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { ProtectedMiddleware } from '../../config/middlewares/protected.middleware'
import type { UserVerificationMiddleware } from '../../config/middlewares/user-verification.middleware'

export class ContractsRouter {
  constructor(
    private readonly app: Lykos,
    private readonly controller: ContractsController,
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
    this.app.group('/api/contracts', (auth) => {
      auth.GET('/me', this.controller.findMe, protectedMiddleware.auth())
      auth.GET('/', this.controller.findAll, protectedMiddleware.admin())
      auth.GET('/:contractId', this.controller.findOne, protectedMiddleware.auth())
      auth.POST(
        '/complete/:contractId',
        this.controller.complete,
        protectedMiddleware.client(),
        this.userVerificationMiddleware.middleware,
      )
      auth.POST(
        '/deliver/:contractId',
        this.controller.deliver,
        protectedMiddleware.freelancer(),
        this.userVerificationMiddleware.middleware,
      )
    })
  }
}
