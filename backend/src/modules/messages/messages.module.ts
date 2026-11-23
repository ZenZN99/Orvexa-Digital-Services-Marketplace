import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { MessagesController } from './messages.controller'
import { MessagesRouter } from './messages.route'
import { MessagesService } from './messages.service'
import { MessageSchema } from './schemas/message.schema'
import { ContractSchema } from '../contracts/schemas/contract.schema'
import { NotificationsModule } from '../notifications/notifications.module'
import { NotificationsService } from '../notifications/notifications.service'
import { MessageGateway } from '../../config/gateways/message.gateway'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'

export class MessagesModule extends DIModule {
  override imports = [NotificationsModule]
  override providers = [
    value(MessageSchema),
    value(ContractSchema),
    MessageGateway,
    bind(MessagesService, MessageSchema, ContractSchema, NotificationsService, MessageGateway),
    UserActiveMiddleware,
    RolesMiddleware,
  ]
  override controllers = [bind(MessagesController, MessagesService)]
  override routers = [
    bind(
      MessagesRouter,
      Lykos,
      MessagesController,
      AuthMiddleware,
      UserActiveMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: MessagesController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
