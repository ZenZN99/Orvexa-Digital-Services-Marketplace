import { UserVerificationStatus } from './schemas/enums/user-verification.enum'
import { buildPagination, getPagination } from '../../utilities/pagination'
import type { UserVerificationsService } from './user-verifications.service'
import type { ContextHandler } from 'lykosjs'
import { verifyUser } from '../../config/token/verify-user'

export class UserVerificationsController {
  constructor(private readonly userVerificationsService: UserVerificationsService) {}

  readonly create: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id

    const formData = await ctx.formData()

    const result = await this.userVerificationsService.create(userId, formData)

    if (result.type === 'resubmitted') {
      return reply.OK({
        success: true,
        message: 'Verification request resubmitted successfully',
        data: result.data,
      })
    }

    return reply.Created({
      success: true,
      message: 'Verification request submitted successfully.',
      data: result.data,
    })
  }

  readonly findPending: ContextHandler = async (ctx, reply) => {
    const { page, limit, offset } = getPagination(ctx)

    const result = await this.userVerificationsService.findPending(page, limit, offset)

    return reply.OK({
      success: true,
      data: {
        verifications: result.verifications,
        pagination: buildPagination(result.total, page, limit),
      },
    })
  }

  readonly tryAgain: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id

    const result = await this.userVerificationsService.tryAgain(userId)

    return reply.OK({
      success: true,
      data: result.data,
    })
  }

  readonly update: ContextHandler = async (ctx, reply) => {
    const adminId = ctx.user!.id
    const { verificationId } = ctx.params

    if (!verificationId) {
      return reply.NotFound({
        success: false,
        message: 'Verification ID is required',
      })
    }

    const body = await ctx.json<{
      status: UserVerificationStatus | null
      rejectionReason: string | null
    }>()

    const result = await this.userVerificationsService.update(adminId, verificationId, body)

    return reply.OK({
      success: true,
      message: 'Verification request reviewed successfully.',
      data: result.data,
    })
  }

  verifyToken(token: string) {
    return verifyUser(token)
  }
}
