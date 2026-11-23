import { bind, value, defineAuth, DIModule, Lykos, AuthMiddleware } from 'lykosjs'
import { FreelancersController } from './freelancers.controller'
import { FreelancersRouter } from './freelancers.route'
import { FreelancerSchema } from './schemas/freelancer.schema'
import { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'
import { RolesMiddleware } from '../../config/middlewares/roles.middleware'

export class FreelancersModule extends DIModule {
  override providers = [value(FreelancerSchema), UserActiveMiddleware, RolesMiddleware]
  override controllers = [bind(FreelancersController, FreelancerSchema)]
  override routers = [
    bind(
      FreelancersRouter,
      Lykos,
      FreelancersController,
      AuthMiddleware,
      UserActiveMiddleware,
      RolesMiddleware,
    ),
  ]
  override auth = defineAuth({
    verifier: FreelancersController,
    mode: 'cookie',
    cookieName: 'token',
  })
}
