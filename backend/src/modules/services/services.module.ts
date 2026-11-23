import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { ServicesController } from './services.controller'
import { ServicesRouter } from './services.route'
import { ServicesService } from './services.service'
import { ServiceSchema } from './schemas/service.schema'
import { FreelancerSchema } from '../freelancers/schemas/freelancer.schema'
import { UserSchema } from '../users/schemas/user.schema'
import { UserVerificationSchema } from '../user-verifications/schemas/user-verification.schema'
import { NotificationsModule } from '../notifications/notifications.module'
import { NotificationsService } from '../notifications/notifications.service'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { UserVerificationMiddleware } from '../../config/middlewares/user-verification.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'

export class ServicesModule extends DIModule {
  override imports = [NotificationsModule]
  override providers = [
    value(ServiceSchema),
    value(FreelancerSchema),
    value(UserSchema),
    value(UserVerificationSchema),
    bind(ServicesService, ServiceSchema, FreelancerSchema, UserSchema, NotificationsService),
    UserActiveMiddleware,
    bind(UserVerificationMiddleware, UserVerificationSchema),
    RolesMiddleware,
  ]
  override controllers = [bind(ServicesController, ServicesService)]
  override routers = [
    bind(
      ServicesRouter,
      Lykos,
      ServicesController,
      AuthMiddleware,
      UserActiveMiddleware,
      UserVerificationMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: ServicesController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
