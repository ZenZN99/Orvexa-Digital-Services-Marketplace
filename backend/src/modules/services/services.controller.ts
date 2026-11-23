import type { ContextHandler } from 'lykosjs'
import { ServiceStatus } from './schemas/enums/service.enum'
import { getPagination } from '../../utilities/pagination'
import type { ServicesService } from './services.service'
import type { AuthenticationUser } from '../users/schemas/user.schema'
import { verifyUser } from '../../config/token/verify-user'

export class ServicesController {
  constructor(private readonly servicesService: ServicesService) {}
  readonly create: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id
    const formData = await ctx.formData()

    const result = await this.servicesService.create(userId, formData)

    return reply.Created({
      success: result.success,
      message: result.message,
      data: result.data,
    })
  }

  readonly findAll: ContextHandler = async (ctx, reply) => {
    const { page, limit, offset } = getPagination(ctx)

    const result = await this.servicesService.findAll(page, limit, offset)

    return reply.OK({
      success: result.success,
      data: {
        services: result.data,
        pagination: result.pagination,
      },
    })
  }

  readonly findMe: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id

    const result = await this.servicesService.findMe(userId)

    return reply.OK({
      success: result.success,
      data: result.data,
    })
  }

  readonly findByFreelancer: ContextHandler = async (ctx, reply) => {
    const { userId } = ctx.params

    if (!userId) {
      return reply.BadRequest({
        success: false,
        message: 'User ID is required',
      })
    }

    const result = await this.servicesService.findByFreelancer(userId)

    return reply.OK({
      success: result.success,
      data: result.data,
    })
  }

  readonly findOne: ContextHandler = async (ctx, reply) => {
    const { serviceId } = ctx.params

    if (!serviceId) {
      return reply.BadRequest({
        success: false,
        message: 'Service ID is required',
      })
    }

    const result = await this.servicesService.findOne(serviceId)

    return reply.OK({
      success: result.success,
      data: result.data,
    })
  }

  readonly findPending: ContextHandler = async (ctx, reply) => {
    const { page, limit, offset } = getPagination(ctx)

    const result = await this.servicesService.findPending(page, limit, offset)

    return reply.OK({
      success: result.success,
      data: {
        services: result.data,
        pagination: result.pagination,
      },
    })
  }

  readonly update: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id
    const { serviceId } = ctx.params

    if (!serviceId) {
      return reply.BadRequest({
        success: false,
        message: 'Service ID is required',
      })
    }

    const formData = await ctx.formData()

    const result = await this.servicesService.update(userId, serviceId, formData)

    return reply.OK({
      success: result.success,
      message: result.message,
      data: result.data,
    })
  }

  readonly updateStatus: ContextHandler = async (ctx, reply) => {
    const adminId = ctx.user!.id
    const { serviceId } = ctx.params

    if (!serviceId) {
      return reply.BadRequest({
        success: false,
        message: 'Service ID is required',
      })
    }

    const body = await ctx.json<{
      status: ServiceStatus
      reason: string
    }>()

    const result = await this.servicesService.updateStatus(
      adminId,
      serviceId,
      body.status,
      body.reason,
    )

    return reply.OK({
      success: result.success,
      message: result.message,
      data: result.data,
    })
  }

  readonly delete: ContextHandler = async (ctx, reply) => {
    const currentUser = ctx.user
    const { serviceId } = ctx.params

    if (!serviceId) {
      return reply.BadRequest({
        success: false,
        message: 'Service ID is required',
      })
    }

    const result = await this.servicesService.delete(currentUser as AuthenticationUser, serviceId)

    return reply.OK({
      success: result.success,
      message: result.message,
    })
  }

  verifyToken(token: string) {
    return verifyUser(token)
  }
}
