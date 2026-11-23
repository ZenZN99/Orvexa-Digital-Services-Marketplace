import type { ContextHandler } from 'lykosjs'
import { buildPagination, getPagination } from '../../utilities/pagination'
import type { SupportConversationsService } from './support-conversations.service'
import { verifyUser } from '../../config/token/verify-user'

export class SupportConversationsController {
  constructor(private readonly supportConversationsService: SupportConversationsService) {}

  readonly create: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id

    const result = await this.supportConversationsService.create(userId)

    return reply.Created({
      success: true,
      message: 'Support conversation created succssfully',
      data: result.conversation,
    })
  }

  readonly findAll: ContextHandler = async (ctx, reply) => {
    const { page, limit, offset } = getPagination(ctx)

    const result = await this.supportConversationsService.findAll(page, limit, offset)

    return reply.OK({
      success: true,
      data: {
        conversations: result.conversations,
        pagination: buildPagination(result.total, page, limit),
      },
    })
  }

  readonly findMe: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id

    const result = await this.supportConversationsService.findMe(userId)

    return reply.OK({
      success: true,
      data: result.conversations,
    })
  }

  readonly findOne: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id
    const { conversationId } = ctx.params

    if (!conversationId) {
      return reply.BadRequest({
        success: false,
        message: 'Support conversation ID is required.',
      })
    }
    const result = await this.supportConversationsService.findOne(userId, conversationId)

    return reply.OK({
      success: true,
      data: result.conversation,
    })
  }

  readonly toggle: ContextHandler = async (ctx, reply) => {
    const adminId = ctx.user!.id
    const { conversationId } = ctx.params

    if (!conversationId) {
      return reply.BadRequest({
        success: false,
        message: 'Support conversation ID is required.',
      })
    }

    const result = await this.supportConversationsService.toggle(adminId, conversationId)

    return reply.OK({
      success: true,
      message: result.message,
      data: result.data,
    })
  }

  verifyToken(token: string) {
    return verifyUser(token)
  }
}
