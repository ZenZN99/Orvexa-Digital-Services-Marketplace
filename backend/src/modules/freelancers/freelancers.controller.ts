import { Validator, type ContextHandler } from 'lykosjs'
import type { FreelancerSchema } from './schemas/freelancer.schema'
import type { JobTitle, Skills } from './schemas/enums/freelancers.enum'
import { UpdateFreelancerRule } from './rules/update.rule'
import { verifyUser } from '../../config/token/verify-user'

export class FreelancersController {
  constructor(private readonly freelancerSchema: typeof FreelancerSchema) {}

  readonly findMe: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id

    const freelancer = await this.freelancerSchema.findOne({
      where: { userId },
    })

    if (!freelancer) {
      return reply.NotFound({
        success: false,
        message: 'Freelancer profile not found',
      })
    }

    return reply.OK({
      success: true,
      data: freelancer,
    })
  }

  readonly findOne: ContextHandler = async (ctx, reply) => {
    const { id } = ctx.params

    const freelancer = await this.freelancerSchema.findOne({
      where: { userId: id },
    })

    if (!freelancer) {
      return reply.NotFound({
        success: false,
        message: 'Freelancer profile not found',
      })
    }

    return reply.OK({
      success: true,
      data: freelancer,
    })
  }

  readonly update: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id

    const freelancer = await this.freelancerSchema.findOne({
      where: { userId },
    })

    if (!freelancer) {
      return reply.NotFound({
        success: false,
        message: 'Freelancer profile not found',
      })
    }

    const body = await ctx.json<{
      jobTitle?: JobTitle
      about?: string
      skills?: Skills[]
      website?: string
    }>()

    const validation = Validator.validate(body, UpdateFreelancerRule)

    if (!validation.valid) {
      return reply.UnprocessableContent({
        success: false,
        message: 'Validation failed',
        errors: validation.errors,
      })
    }

    const data = validation.data

    const updateData = Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined),
    )

    await freelancer.update(updateData)

    return reply.OK({
      success: true,
      message: 'Freelancer profile updated successfully',
      data: freelancer,
    })
  }

  verifyToken(token: string) {
    return verifyUser(token)
  }
}
