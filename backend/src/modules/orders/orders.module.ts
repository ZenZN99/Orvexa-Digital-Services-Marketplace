import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { OrdersController } from './orders.controller'
import { OrdersRouter } from './orders.route'
import { OrdersService } from './orders.service'
import { OrderSchema } from './schemas/order.schema'
import { CartSchema } from '../carts/schemas/cart.schema'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import { CartItemSchema } from '../carts/schemas/cart-item.schema'

export class OrdersModule extends DIModule {
  override providers = [
    value(OrderSchema),
    value(CartSchema),
    value(CartItemSchema),
    bind(OrdersService, OrderSchema, CartSchema, CartItemSchema),
    UserActiveMiddleware,
    RolesMiddleware,
  ]
  override controllers = [bind(OrdersController, OrdersService)]
  override routers = [
    bind(
      OrdersRouter,
      Lykos,
      OrdersController,
      AuthMiddleware,
      UserActiveMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: OrdersController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
