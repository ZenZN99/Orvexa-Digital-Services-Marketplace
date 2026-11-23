import type { PaymentsService } from './payments.service'
import { getPagination } from '../../utilities/pagination'
import { Validator, type ContextHandler } from 'lykosjs'
import { RechargeBalanceRule } from './rules/recharge-balance.rule'
import { verifyUser } from '../../config/token/verify-user'

export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  readonly pay: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id
    const { orderId } = ctx.params

    if (!orderId) {
      return reply.BadRequest({
        success: false,
        message: 'Order ID is required',
      })
    }

    const result = await this.paymentsService.pay(userId, orderId)

    return reply.OK({
      success: result.success,
      message: result.message,
      data: result.data,
    })
  }

  readonly findAll: ContextHandler = async (ctx, reply) => {
    const { page, limit, offset } = getPagination(ctx)

    const result = await this.paymentsService.findAll(page, limit, offset)

    return reply.OK({
      success: result.success,
      data: {
        payments: result.data,
        pagination: result.pagination,
      },
    })
  }

  readonly findMe: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id

    const result = await this.paymentsService.findMe(userId)

    return reply.OK({
      success: result.success,
      data: result.data,
    })
  }

  readonly findOne: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id
    const { paymentId } = ctx.params

    if (!paymentId) {
      return reply.BadRequest({
        success: false,
        message: 'Payment ID is required',
      })
    }

    const result = await this.paymentsService.findOne(userId, paymentId)

    return reply.OK({
      success: result.success,
      data: result.data,
    })
  }

  readonly rechargeBalance: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id

    const { amount } = await ctx.json<{ amount: number }>()

    const validation = Validator.validate({ amount }, RechargeBalanceRule)

    if (!validation.valid) {
      return reply.OK({
        success: false,
        message: 'Validation failed',
        errors: validation.errors,
      })
    }

    const result = await this.paymentsService.rechargeBalance(userId, amount)

    return reply.OK({
      success: result.success,
      message: result.message,
      data: result.data,
    })
  }

  verifyToken(token: string) {
    return verifyUser(token)
  }
}
