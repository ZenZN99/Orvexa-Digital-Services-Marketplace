import type { Lykos, AuthMiddleware } from 'lykosjs'
import { NotificationsController } from './notifications.controller'
import { ProtectedMiddleware } from '../../config/middlewares/protected.middleware'
import type { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import type { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'

export class NotificationsRouter {
  constructor(
    private readonly app: Lykos,
    private readonly controller: NotificationsController,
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
      '/api/notifications',
      (auth) => {
        auth.GET('/me', this.controller.findMe)
        auth.PATCH('/:notificationId/read', this.controller.markAsRead)
        auth.PATCH('/read-all', this.controller.markAllAsRead)
        auth.DELETE('/:notificationId', this.controller.delete)
      },
      protectedMiddleware.auth(),
    )
  }
}
