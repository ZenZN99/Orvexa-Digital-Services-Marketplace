import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { ReviewsController } from './reviews.controller'
import { ReviewsRouter } from './reviews.route'
import { ReviewsService } from './reviews.service'
import { ReviewSchema } from './schemas/review.schema'
import { ContractSchema } from '../contracts/schemas/contract.schema'
import { UserSchema } from '../users/schemas/user.schema'
import { PaymentSchema } from '../payments/schemas/payment.schema'
import { ServiceSchema } from '../services/schemas/service.schema'
import { FreelancerSchema } from '../freelancers/schemas/freelancer.schema'
import { NotificationsModule } from '../notifications/notifications.module'
import { NotificationsService } from '../notifications/notifications.service'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'

export class ReviewsModule extends DIModule {
  override imports = [NotificationsModule]
  override providers = [
    value(ReviewSchema),
    value(ContractSchema),
    value(UserSchema),
    value(PaymentSchema),
    value(ServiceSchema),
    value(FreelancerSchema),
    bind(
      ReviewsService,
      ReviewSchema,
      ContractSchema,
      UserSchema,
      PaymentSchema,
      ServiceSchema,
      FreelancerSchema,
      NotificationsService,
    ),
    UserActiveMiddleware,
    RolesMiddleware,
  ]
  override controllers = [bind(ReviewsController, ReviewsService)]
  override routers = [
    bind(
      ReviewsRouter,
      Lykos,
      ReviewsController,
      AuthMiddleware,
      UserActiveMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: ReviewsController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
