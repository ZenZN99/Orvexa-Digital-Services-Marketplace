import type { AuthMiddleware, Lykos } from 'lykosjs'
import { MessagesController } from './messages.controller'
import { ProtectedMiddleware } from '../../config/middlewares/protected.middleware'
import type { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import type { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'

export class MessagesRouter {
  constructor(
    private readonly app: Lykos,
    private readonly controller: MessagesController,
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
      '/api/messages',
      (auth) => {
        auth.POST('/:contractId', this.controller.create)
        auth.GET('/', this.controller.findAll, protectedMiddleware.admin())
        auth.GET('/:contractId', this.controller.findMe)
        auth.DELETE('/:messageId', this.controller.delete)
      },
      protectedMiddleware.auth(),
    )
  }
}
