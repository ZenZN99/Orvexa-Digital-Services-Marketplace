import { AuthModule } from './modules/auth/auth.module'
import { UsersModule } from './modules/users/users.module'
import { UserProfilesModule } from './modules/user-profiles/user-profiles.module'
import { UserVerificationsModule } from './modules/user-verifications/user-verifications.module'
import { FreelancersModule } from './modules/freelancers/freelancers.module'
import { ServicesModule } from './modules/services/services.module'
import { CartsModule } from './modules/carts/carts.module'
import { OrdersModule } from './modules/orders/orders.module'
import { PaymentsModule } from './modules/payments/payments.module'
import { ContractsModule } from './modules/contracts/contracts.module'
import { PlatformWalletsModule } from './modules/platform-wallets/platform-wallets.module'
import { MessagesModule } from './modules/messages/messages.module'
import { ReviewsModule } from './modules/reviews/reviews.module'
import { SupportConversationsModule } from './modules/support-conversations/support-conversations.module'
import { SupportMessagesModule } from './modules/support-messages/support-messages.module'
import { NotificationsModule } from './modules/notifications/notifications.module'

export const Modules = [
  AuthModule,
  UsersModule,
  UserProfilesModule,
  UserVerificationsModule,
  FreelancersModule,
  ServicesModule,
  CartsModule,
  OrdersModule,
  PaymentsModule,
  ContractsModule,
  PlatformWalletsModule,
  MessagesModule,
  ReviewsModule,
  SupportConversationsModule,
  SupportMessagesModule,
  NotificationsModule,
]
