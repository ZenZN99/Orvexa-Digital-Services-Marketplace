import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { CartsController } from './carts.controller'
import { CartsRouter } from './carts.route'
import { CartSchema } from './schemas/cart.schema'
import { ServiceSchema } from '../services/schemas/service.schema'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'
import { CartItemSchema } from './schemas/cart-item.schema'

export class CartsModule extends DIModule {
  override providers = [
    value(CartSchema),
    value(CartItemSchema),
    value(ServiceSchema),
    UserActiveMiddleware,
    RolesMiddleware,
  ]
  override controllers = [bind(CartsController, CartSchema, CartItemSchema, ServiceSchema)]
  override routers = [
    bind(
      CartsRouter,
      Lykos,
      CartsController,
      AuthMiddleware,
      UserActiveMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: CartsController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
