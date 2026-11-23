import type { ContextHandler } from 'lykosjs'
import type { NotificationType } from './schemas/enums/notification.enum'
import type { NotificationsService } from './notifications.service'
import type { AuthenticationUser } from '../users/schemas/user.schema'
import { verifyUser } from '../../config/token/verify-user'

export class NotificationsController {
  constructor(private readonly notificationService: NotificationsService) {}

  readonly create: ContextHandler = async (ctx, reply) => {
    const data = await ctx.json<{
      senderId: string
      receiverId: string
      targetId?: string | null
      type: NotificationType
      message: string
      link?: string | null
    }>()

    const result = await this.notificationService.create(data)

    return reply.Created({
      success: result?.success,
      message: result?.message,
      data: result?.data,
    })
  }

  readonly findMe: ContextHandler = async (ctx, reply) => {
    const currentUser = ctx.user!

    const result = await this.notificationService.findMe(currentUser as AuthenticationUser)

    return reply.OK({
      success: result.success,
      data: result.data,
    })
  }

  readonly markAsRead: ContextHandler = async (ctx, reply) => {
    const currentUser = ctx.user!
    const { notificationId } = ctx.params

    if (!notificationId) {
      return reply.BadRequest({
        success: false,
        message: 'Notification ID is required',
      })
    }

    const result = await this.notificationService.markAsRead(
      currentUser as AuthenticationUser,
      notificationId,
    )

    return reply.OK({
      success: result.success,
      message: result.message,
      data: result.data,
    })
  }

  readonly markAllAsRead: ContextHandler = async (ctx, reply) => {
    const currentUser = ctx.user!

    const result = await this.notificationService.markAllAsRead(currentUser as AuthenticationUser)

    return reply.OK({
      success: result.success,
      message: result.message,
    })
  }

  readonly delete: ContextHandler = async (ctx, reply) => {
    const currentUser = ctx.user!
    const { notificationId } = ctx.params

    if (!notificationId) {
      return reply.BadRequest({
        success: false,
        message: 'Notification ID is required',
      })
    }

    const result = await this.notificationService.delete(
      currentUser as AuthenticationUser,
      notificationId,
    )

    return reply.OK({
      success: result.success,
      message: result.message,
    })
  }

  verifyToken(token: string) {
    return verifyUser(token)
  }
}
