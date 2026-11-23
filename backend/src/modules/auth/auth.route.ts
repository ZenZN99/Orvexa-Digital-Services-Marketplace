import type { AuthMiddleware, Lykos } from 'lykosjs'
import { AuthController } from './auth.controller'
import type { UserActiveMiddleware } from '../../config/middlewares/user-active.middleware'

export class AuthRouter {
  constructor(
    private readonly app: Lykos,
    private readonly controller: AuthController,
    private readonly authMiddleware: AuthMiddleware,
    private readonly userActiveMiddleware: UserActiveMiddleware,
  ) {}

  register(): void {
    // Public routes
    this.app.group('/api/auth', (guest) => {
      guest.POST('/register', this.controller.register)
      guest.POST('/login', this.controller.login)
      guest.POST('/refreshToken', this.controller.refreshToken)

      // Protected routes
      guest.group('/', (auth) => {
        auth.POST('/logout', this.controller.logout, this.authMiddleware.middleware)
        auth.GET(
          '/me',
          this.controller.me,
          this.authMiddleware.middleware,
          this.userActiveMiddleware.middleware,
        )
      })
    })
  }
}
