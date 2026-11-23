import type { ContextHandler } from 'lykosjs'
import { getPagination } from '../../utilities/pagination'
import type { ReviewsService } from './reviews.service'
import { verifyUser } from '../../config/token/verify-user'

export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  readonly create: ContextHandler = async (ctx, reply) => {
    const clientId = ctx.user!.id
    const { contractId } = ctx.params

    if (!contractId) {
      return reply.BadRequest({
        success: false,
        message: 'Contract ID is required',
      })
    }

    const body = await ctx.json<{
      rating: number
      comment: string | null
    }>()

    const result = await this.reviewsService.create(clientId, contractId, body)

    return reply.Created({
      success: result.success,
      message: result.message,
      data: result.data,
    })
  }

  readonly findMe: ContextHandler = async (ctx, reply) => {
    const userId = ctx.user!.id
    const { page, limit, offset } = getPagination(ctx)

    const result = await this.reviewsService.findMe(userId, page, limit, offset)

    return reply.OK(result)
  }

  readonly findByFreelancer: ContextHandler = async (ctx, reply) => {
    const { userId } = ctx.params
    const { page, limit, offset } = getPagination(ctx)

    if (!userId) {
      return reply.BadRequest({
        success: false,
        message: 'User ID is required',
      })
    }

    const result = await this.reviewsService.findByFreelancer(userId, page, limit, offset)

    return reply.OK(result)
  }

  readonly findAllByService: ContextHandler = async (ctx, reply) => {
    const { serviceId } = ctx.params
    const { page, limit, offset } = getPagination(ctx)

    if (!serviceId) {
      return reply.BadRequest({
        success: false,
        message: 'Service ID is required',
      })
    }

    const result = await this.reviewsService.findAllByService(serviceId, page, limit, offset)

    return reply.OK(result)
  }

  readonly findOne: ContextHandler = async (ctx, reply) => {
    const { reviewId } = ctx.params

    if (!reviewId) {
      return reply.BadRequest({
        success: false,
        message: 'Review ID is required',
      })
    }

    const result = await this.reviewsService.findOne(reviewId)

    // Return the review.
    return reply.OK(result.review)
  }

  verifyToken(token: string) {
    return verifyUser(token)
  }
}
