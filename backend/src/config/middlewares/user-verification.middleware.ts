import type { Context, Reply } from 'lykosjs'
import type { UserVerificationSchema } from '../../modules/user-verifications/schemas/user-verification.schema'
import { UserVerificationStatus } from '../../modules/user-verifications/schemas/enums/user-verification.enum'

export class UserVerificationMiddleware {
  constructor(private readonly userVerificationSchema: typeof UserVerificationSchema) {}

  readonly middleware = async (
    ctx: Context,
    reply: Reply,
    spongNext: () => Promise<Response>,
  ): Promise<Response> => {
    if (!ctx.user) {
      return reply.Unauthorized({
        success: false,
        message: 'You are not authenticated',
      })
    }

    const verification = await this.userVerificationSchema.findOne({
      where: {
        userId: ctx.user.id,
        status: UserVerificationStatus.APPROVED,
      },
    })

    if (!verification) {
      return reply.Forbidden({
        success: false,
        message: 'User verification is required',
      })
    }

    return spongNext()
  }
}
