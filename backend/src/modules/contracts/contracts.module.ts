import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { ContractsController } from './contracts.controller'
import { ContractsRouter } from './contracts.route'
import { ContractsService } from './contracts.service'
import { ContractSchema } from './schemas/contract.schema'
import { UserSchema } from '../users/schemas/user.schema'
import { FreelancerSchema } from '../freelancers/schemas/freelancer.schema'
import { OrderSchema } from '../orders/schemas/order.schema'
import { ServiceSchema } from '../services/schemas/service.schema'
import { PlatformWalletSchema } from '../platform-wallets/schemas/platform-wallet.schema'
import { PaymentSchema } from '../payments/schemas/payment.schema'
import { NotificationsModule } from '../notifications/notifications.module'
import { NotificationsService } from '../notifications/notifications.service'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { UserVerificationMiddleware } from '../../config/middlewares/user-verification.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import { UserVerificationSchema } from '../user-verifications/schemas/user-verification.schema'

export class ContractsModule extends DIModule {
  override imports = [NotificationsModule]
  override providers = [
    value(ContractSchema),
    value(UserSchema),
    value(UserVerificationSchema),
    value(FreelancerSchema),
    value(OrderSchema),
    value(ServiceSchema),
    value(PlatformWalletSchema),
    value(PaymentSchema),
    bind(
      ContractsService,
      ContractSchema,
      UserSchema,
      FreelancerSchema,
      OrderSchema,
      ServiceSchema,
      PlatformWalletSchema,
      PaymentSchema,
      NotificationsService,
    ),

    UserActiveMiddleware,
    bind(UserVerificationMiddleware, UserVerificationSchema),
    RolesMiddleware,
  ]
  override controllers = [bind(ContractsController, ContractsService)]
  override routers = [
    bind(
      ContractsRouter,
      Lykos,
      ContractsController,
      AuthMiddleware,
      UserActiveMiddleware,
      UserVerificationMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: ContractsController,
    mode: 'cookie',
    cookieName: 'token',
  })

  override exports = [ContractsService]
}
