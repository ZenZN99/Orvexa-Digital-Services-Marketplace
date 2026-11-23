import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { SupportConversationsController } from './support-conversations.controller'
import { SupportConversationsRouter } from './support-conversations.route'
import { SupportConversationsService } from './support-conversations.service'
import { SupportConversationSchema } from './schemas/support-conversation.schema'
import { UserSchema } from '../users/schemas/user.schema'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'

export class SupportConversationsModule extends DIModule {
  override providers = [
    value(SupportConversationSchema),
    value(UserSchema),
    bind(SupportConversationsService, SupportConversationSchema, UserSchema),
    UserActiveMiddleware,
    RolesMiddleware,
  ]
  override controllers = [bind(SupportConversationsController, SupportConversationsService)]
  override routers = [
    bind(
      SupportConversationsRouter,
      Lykos,
      SupportConversationsController,
      AuthMiddleware,
      UserActiveMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: SupportConversationsController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
