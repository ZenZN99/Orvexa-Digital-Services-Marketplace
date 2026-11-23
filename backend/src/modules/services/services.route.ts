import type { AuthMiddleware, Lykos } from 'lykosjs'
import { ServicesController } from './services.controller'
import type { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import type { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import { ProtectedMiddleware } from '../../config/middlewares/protected.middleware'
import type { UserVerificationMiddleware } from '../../config/middlewares/user-verification.middleware'

export class ServicesRouter {
  constructor(
    private readonly app: Lykos,
    private readonly controller: ServicesController,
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

    this.app.group('/api/services', (guest) => {
      // Public routes
      guest.GET('/', this.controller.findAll)
      guest.GET('/:serviceId', this.controller.findOne)

      // Protected routes
      guest.group('/', (auth) => {
        auth.use(protectedMiddleware.auth())

        auth.GET('/me', this.controller.findMe)
        auth.GET('/freelancer/:userId', this.controller.findByFreelancer)

        auth.group('/', (verified) => {
          verified.use(this.userVerificationMiddleware.middleware)

          verified.PUT('/:serviceId', this.controller.update)
          verified.DELETE('/:serviceId', this.controller.delete)

          // Verified freelancer
          verified.group('/', (freelancer) => {
            freelancer.use(protectedMiddleware.freelancer())

            freelancer.POST('/', this.controller.create)
          })

          // Verified admin
          verified.group('/', (admin) => {
            admin.use(protectedMiddleware.admin())

            admin.GET('/pending', this.controller.findPending)
            admin.PUT('/:serviceId/status', this.controller.updateStatus)
          })
        })
      })
    })
  }
}
