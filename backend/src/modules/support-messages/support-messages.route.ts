import type { Lykos, AuthMiddleware } from 'lykosjs'
import { SupportMessagesController } from './support-messages.controller'
import type { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import type { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import { ProtectedMiddleware } from '../../config/middlewares/protected.middleware'

export class SupportMessagesRouter {
  constructor(
    private readonly app: Lykos,
    private readonly controller: SupportMessagesController,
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
    this.app.group('/api/support-messages', (auth) => {
      auth.use(protectedMiddleware.auth())

      auth.POST('/:conversationId', this.controller.create)
      auth.GET('/:conversationId', this.controller.findAll)
      auth.PATCH('/:conversationId', this.controller.markAllAsRead)
      auth.PATCH(
        '/:conversationId/:messageId',
        this.controller.delete,
        protectedMiddleware.adminAndSupport(),
      )
    })
  }
}
