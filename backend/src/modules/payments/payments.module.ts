import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { PaymentsController } from './payments.controller'
import { PaymentsRouter } from './payments.route'
import { PaymentsService } from './payments.service'
import { PaymentSchema } from './schemas/payment.schema'
import { OrderSchema } from '../orders/schemas/order.schema'
import { UserSchema } from '../users/schemas/user.schema'
import { ServiceSchema } from '../services/schemas/service.schema'
import { ContractSchema } from '../contracts/schemas/contract.schema'
import { UserVerificationSchema } from '../user-verifications/schemas/user-verification.schema'
import { NotificationsModule } from '../notifications/notifications.module'
import { NotificationsService } from '../notifications/notifications.service'
import { ContractsModule } from '../contracts/contracts.module'
import { ContractsService } from '../contracts/contracts.service'
import { ContractQueue } from '../contracts/queues/contracts.queue'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { UserVerificationMiddleware } from '../../config/middlewares/user-verification.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'

export class PaymentsModule extends DIModule {
  override imports = [NotificationsModule, ContractsModule]
  override providers = [
    value(PaymentSchema),
    value(OrderSchema),
    value(UserSchema),
    value(UserVerificationSchema),
    value(ServiceSchema),
    value(ContractSchema),

    bind(ContractQueue, ContractsService),
    bind(
      PaymentsService,
      PaymentSchema,
      OrderSchema,
      UserSchema,
      ServiceSchema,
      ContractSchema,
      NotificationsService,
      ContractQueue,
    ),

    UserActiveMiddleware,
    bind(UserVerificationMiddleware, UserVerificationSchema),
    RolesMiddleware,
  ]
  override controllers = [bind(PaymentsController, PaymentsService)]
  override routers = [
    bind(
      PaymentsRouter,
      Lykos,
      PaymentsController,
      AuthMiddleware,
      UserActiveMiddleware,
      UserVerificationMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: PaymentsController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
