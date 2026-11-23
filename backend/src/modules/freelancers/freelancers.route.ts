import type { Lykos, AuthMiddleware } from 'lykosjs'
import { FreelancersController } from './freelancers.controller'
import type { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import type { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import { ProtectedMiddleware } from '../../config/middlewares/protected.middleware'

export class FreelancersRouter {
  constructor(
    private readonly app: Lykos,
    private readonly controller: FreelancersController,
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

    this.app.group('/api/freelancers', (auth) => {
      auth.GET('/', this.controller.findMe, protectedMiddleware.auth())
      auth.GET('/:id', this.controller.findOne, protectedMiddleware.auth())
      auth.PUT('/', this.controller.update, protectedMiddleware.freelancer())
    })
  }
}
