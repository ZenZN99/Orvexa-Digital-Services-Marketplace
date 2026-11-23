import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { NotificationsController } from './notifications.controller'
import { NotificationsRouter } from './notifications.route'
import { NotificationsService } from './notifications.service'
import { NotificationSchema } from './schemas/notification.schema'
import { NotificationGateway } from '../../config/gateways/notification.gateway'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'

export class NotificationsModule extends DIModule {
  override providers = [
    value(NotificationSchema),
    NotificationGateway,
    bind(NotificationsService, NotificationSchema, NotificationGateway),
    UserActiveMiddleware,
    RolesMiddleware,
  ]

  override controllers = [bind(NotificationsController, NotificationsService)]
  override routers = [
    bind(
      NotificationsRouter,
      Lykos,
      NotificationsController,
      AuthMiddleware,
      UserActiveMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: NotificationsController,
    mode: 'cookie',
    cookieName: 'token',
  })

  override exports = [NotificationsService]
}
