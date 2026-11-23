import type { UserRole } from '../../modules/users/schemas/enums/users.enum'

export interface RefreshTokenPayload {
  id: string
  role: UserRole
  isActive: boolean
}
