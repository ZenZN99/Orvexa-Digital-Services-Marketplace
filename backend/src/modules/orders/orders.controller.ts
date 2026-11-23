import type { ContextHandler } from 'lykosjs'
import { getPagination } from '../../utilities/pagination'
import type { OrdersService } from './orders.service'
import { verifyUser } from '../../config/token/verify-user'

export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  readonly create: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id

    const result = await this.ordersService.create(userId)

    return reply.Created({
      success: result.success,
      message: result.message,
      data: result.data,
    })
  }

  readonly findAll: ContextHandler = async (ctx, reply) => {
    const { page, limit, offset } = getPagination(ctx)

    const result = await this.ordersService.findAll(page, limit, offset)

    return reply.OK({
      success: result.success,
      data: {
        orders: result.data,
        pagination: result.pagination,
      },
    })
  }

  readonly findMe: ContextHandler = async (ctx, reply) => {
    const clientId = ctx.user!.id

    const result = await this.ordersService.findMe(clientId)

    return reply.OK({
      success: result.success,
      data: result.data,
    })
  }

  readonly findOne: ContextHandler = async (ctx, reply) => {
    const clientId = ctx.user!.id
    const { orderId } = ctx.params

    if (!orderId) {
      return reply.BadRequest({
        success: false,
        message: 'Order ID is required',
      })
    }

    const result = await this.ordersService.findOne(clientId, orderId)

    return reply.OK({
      success: result.success,
      data: result.data,
    })
  }

  readonly delete: ContextHandler = async (ctx, reply) => {
    const clientId = ctx.user!.id
    const { orderId } = ctx.params

    if (!orderId) {
      return reply.BadRequest({
        success: false,
        message: 'Order ID is required',
      })
    }

    const result = await this.ordersService.delete(clientId, orderId)

    return reply.OK({
      success: result.success,
      message: result.message,
    })
  }

  verifyToken(token: string) {
    return verifyUser(token)
  }
}
