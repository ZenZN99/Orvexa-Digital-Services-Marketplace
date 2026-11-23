import type { ContextHandler } from 'lykosjs'
import { getPagination } from '../../utilities/pagination'
import { UserRole } from './schemas/enums/users.enum'
import type { UsersService } from './users.service'
import { verifyUser } from '../../config/token/verify-user'

export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  readonly findAll: ContextHandler = async (ctx, reply) => {
    const { page, limit, offset } = getPagination(ctx)

    const result = await this.usersService.findAll(page, limit, offset)

    return reply.OK({
      success: result.success,
      data: {
        users: result.safeUsers,
        pagination: result.pagination,
      },
    })
  }

  readonly findOne: ContextHandler = async (ctx, reply) => {
    const { id } = ctx.params

    if (!id) {
      return reply.NotFound({
        success: false,
        message: 'User ID is required',
      })
    }

    const result = await this.usersService.findOne(id)

    return reply.OK({
      success: result.success,
      data: result.data,
    })
  }

  readonly updateRole: ContextHandler = async (ctx, reply) => {
    const { id } = ctx.params
    const { role } = await ctx.json<{ role: UserRole }>()

    if (!id) {
      return reply.NotFound({
        success: false,
        message: 'User ID is required',
      })
    }

    const result = await this.usersService.updateRole(id, role)

    return reply.OK({
      success: result.success,
      message: result.message,
    })
  }

  readonly block: ContextHandler = async (ctx, reply) => {
    const adminId = ctx.user!.id
    const { id } = ctx.params

    if (!id) {
      return reply.NotFound({
        success: false,
        message: 'User ID is required',
      })
    }

    const result = await this.usersService.block(adminId, id)

    return reply.OK({
      success: result.success,
      message: result.message,
    })
  }

  verifyToken(token: string) {
    return verifyUser(token)
  }
}
