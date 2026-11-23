import type { ContextHandler } from 'lykosjs'
import { getPagination } from '../../utilities/pagination'
import type { MessagesService } from './messages.service'
import type { AuthenticationUser } from '../users/schemas/user.schema'
import { verifyUser } from '../../config/token/verify-user'

export class MessagesController {
  constructor(private readonly messagesService: MessagesService) {}

  readonly create: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id
    const { contractId } = ctx.params

    if (!contractId) {
      return reply.BadRequest({
        success: false,
        message: 'Contract ID is required',
      })
    }

    const formData = await ctx.formData()

    const result = await this.messagesService.create(userId, contractId, formData)

    return reply.Created({
      success: result.success,
      message: result.message,
      data: result.data,
    })
  }

  readonly findAll: ContextHandler = async (ctx, reply) => {
    const { page, limit, offset } = getPagination(ctx)

    const result = await this.messagesService.findAll(page, limit, offset)

    return reply.OK({
      success: result.success,
      data: {
        messages: result.data,
        pagination: result.pagination,
      },
    })
  }

  readonly findMe: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id
    const { contractId } = ctx.params

    if (!contractId) {
      return reply.BadRequest({
        success: false,
        message: 'Contract ID is required',
      })
    }

    const result = await this.messagesService.findMe(userId, contractId)

    return reply.OK({
      success: result.success,
      data: result.data,
    })
  }

  readonly delete: ContextHandler = async (ctx, reply) => {
    const currentUser = ctx.user!
    const { messageId } = ctx.params

    if (!messageId) {
      return reply.BadRequest({
        success: false,
        message: 'Message ID is required',
      })
    }

    const result = await this.messagesService.delete(currentUser as AuthenticationUser, messageId)

    return reply.OK({
      success: result.success,
      message: result.message,
    })
  }

  verifyToken(token: string) {
    return verifyUser(token)
  }
}
