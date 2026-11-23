import type { ContextHandler } from 'lykosjs'
import { getPagination } from '../../utilities/pagination'
import type { ContractsService } from './contracts.service'
import { verifyUser } from '../../config/token/verify-user'

export class ContractsController {
  constructor(private readonly contractsService: ContractsService) {}
  readonly findMe: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id

    const result = await this.contractsService.findMe(userId)

    return reply.OK({
      success: result.success,
      data: result.data,
    })
  }

  readonly findAll: ContextHandler = async (ctx, reply) => {
    const { page, limit, offset } = getPagination(ctx)

    const result = await this.contractsService.findAll(page, limit, offset)

    return reply.OK({
      success: result.success,
      data: {
        contracts: result.data,
        pagination: result.pagination,
      },
    })
  }

  readonly findOne: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id
    const { contractId } = ctx.params

    if (!contractId) {
      return reply.BadRequest({
        success: false,
        message: 'Contract ID is required',
      })
    }

    const result = await this.contractsService.findOne(userId, contractId)

    return reply.OK({
      success: result.success,
      data: result.data,
    })
  }

  readonly expire: ContextHandler = async (ctx, reply) => {
    const { contractId } = ctx.params

    if (!contractId) {
      return reply.BadRequest({
        success: false,
        message: 'Contract ID is required',
      })
    }

    const contract = await this.contractsService.expireContract(contractId)

    return reply.OK({
      success: true,
      message: 'Contract expired successfully',
      data: contract,
    })
  }

  readonly complete: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id
    const { contractId } = ctx.params

    if (!contractId) {
      return reply.BadRequest({
        success: false,
        message: 'Contract ID is required',
      })
    }

    const result = await this.contractsService.complete(userId, contractId)

    return reply.OK({
      success: result.success,
      message: result.message,
      data: result.data,
    })
  }

  readonly deliver: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id
    const { contractId } = ctx.params

    if (!contractId) {
      return reply.BadRequest({
        success: false,
        message: 'Contract ID is required',
      })
    }

    const result = await this.contractsService.deliver(userId, contractId)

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
