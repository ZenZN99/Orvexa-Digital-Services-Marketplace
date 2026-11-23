import type { Lykos, AuthMiddleware } from 'lykosjs'
import { ReviewsController } from './reviews.controller'
import { ProtectedMiddleware } from '../../config/middlewares/protected.middleware'
import type { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import type { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'

export class ReviewsRouter {
  constructor(
    private readonly app: Lykos,
    private readonly controller: ReviewsController,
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
    this.app.group('/api/reviews', (auth) => {
      auth.POST('/:contractId', this.controller.create, protectedMiddleware.client())
      auth.GET('/me', this.controller.findMe, protectedMiddleware.auth())
      auth.GET('/freelancer/:userId', this.controller.findByFreelancer, protectedMiddleware.auth())
      auth.GET('/all/:serviceId', this.controller.findAllByService, protectedMiddleware.auth())
      auth.GET('/all/:reviewId', this.controller.findOne, protectedMiddleware.auth())
    })
  }
}
