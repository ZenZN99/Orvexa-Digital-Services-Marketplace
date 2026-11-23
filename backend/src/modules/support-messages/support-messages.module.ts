import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { SupportMessagesController } from './support-messages.controller'
import { SupportMessagesRouter } from './support-messages.route'
import { SupportMessagesService } from './support-messages.service'
import { SupportMessageSchema } from './schemas/support-message.schema'
import { SupportConversationSchema } from '../support-conversations/schemas/support-conversation.schema'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'

export class SupportMessagesModule extends DIModule {
  override providers = [
    value(SupportMessageSchema),
    value(SupportConversationSchema),
    bind(SupportMessagesService, SupportMessageSchema, SupportConversationSchema),
    UserActiveMiddleware,
    RolesMiddleware,
  ]
  override controllers = [bind(SupportMessagesController, SupportMessagesService)]
  override routers = [
    bind(
      SupportMessagesRouter,
      Lykos,
      SupportMessagesController,
      AuthMiddleware,
      UserActiveMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: SupportMessagesController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
