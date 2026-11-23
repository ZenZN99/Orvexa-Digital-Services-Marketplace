import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import type { ContextHandler } from 'lykosjs'
import type { AuthenticationUser } from '../../users/schemas/user.schema'
import { ReviewsController } from '../reviews.controller'
import type { ReviewsService } from '../reviews.service'

// ───────────────────────── types ─────────────────────────

type HandlerCtx = Parameters<ContextHandler>[0]
type HandlerReply = Parameters<ContextHandler>[1]

interface Tagged {
  type: string
  payload: unknown
}

interface FakeReply {
  OK: Mock<(payload: unknown) => Tagged>
  Created: Mock<(payload: unknown) => Tagged>
  BadRequest: Mock<(payload: unknown) => Tagged>
}

interface FakeReviewsService {
  create: Mock<
    (
      clientId: string,
      contractId: string,
      body: { rating: number; comment: string | null },
    ) => Promise<{ success: boolean; message: string; data: unknown }>
  >
  findMe: Mock<(userId: string, page?: number, limit?: number, offset?: number) => Promise<unknown>>
  findByFreelancer: Mock<
    (userId: string, page?: number, limit?: number, offset?: number) => Promise<unknown>
  >
  findAllByService: Mock<
    (serviceId: string, page?: number, limit?: number, offset?: number) => Promise<unknown>
  >
  findOne: Mock<(reviewId: string) => Promise<{ review: unknown }>>
}

// ───────────────────────── helpers ─────────────────────────

const currentUser = { id: 'user-1' } as unknown as AuthenticationUser

const makeCtx = (
  options: {
    params?: Record<string, string>
    query?: URLSearchParams
    body?: unknown
  } = {},
) => {
  const json = mock(async (): Promise<unknown> => options.body)
  const ctx = {
    user: currentUser,
    params: options.params ?? {},
    query: options.query ?? new URLSearchParams(),
    json,
  }
  return { ctx, json }
}

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

const run = (handler: ContextHandler, ctx: object, reply: FakeReply) =>
  handler(ctx as unknown as HandlerCtx, reply as unknown as HandlerReply)

const badRequest = (message: string) => ({
  type: 'bad-request',
  payload: { success: false, message },
})

const pageQuery = () => new URLSearchParams({ page: '2', limit: '5' })

// ───────────────────────── tests ─────────────────────────

describe('ReviewsController', () => {
  let reviewsService: FakeReviewsService
  let reply: FakeReply
  let controller: ReviewsController

  beforeEach(() => {
    reviewsService = {
      create: mock(async () => ({ success: true, message: 'created', data: null as unknown })),
      findMe: mock(async () => ({ success: true, data: {} }) as unknown),
      findByFreelancer: mock(async () => ({ success: true, data: {} }) as unknown),
      findAllByService: mock(async () => ({ success: true, data: {} }) as unknown),
      findOne: mock(async () => ({ review: null as unknown })),
    }

    reply = {
      OK: tagged('ok'),
      Created: tagged('created'),
      BadRequest: tagged('bad-request'),
    }

    controller = new ReviewsController(reviewsService as unknown as ReviewsService)
  })

  // ───────────────────────── create ─────────────────────────
  describe('create', () => {
    const body = { rating: 5, comment: 'Great work' }

    it('returns 400 when the contract id is missing', async () => {
      const { ctx, json } = makeCtx({ body })

      const result = await run(controller.create, ctx, reply)

      expect(asTagged(result)).toEqual(badRequest('Contract ID is required'))
      expect(json).not.toHaveBeenCalled()
      expect(reviewsService.create).not.toHaveBeenCalled()
    })

    it('passes the client, the contract and the parsed body to the service', async () => {
      const { ctx, json } = makeCtx({ params: { contractId: 'contract-1' }, body })

      await run(controller.create, ctx, reply)

      expect(json).toHaveBeenCalledTimes(1)
      expect(reviewsService.create).toHaveBeenCalledWith(currentUser.id, 'contract-1', body)
    })

    it('returns 201 with the created review', async () => {
      const data = { id: 'review-1' }
      reviewsService.create.mockResolvedValue({
        success: true,
        message: 'Review created successfully',
        data,
      })

      const result = await run(
        controller.create,
        makeCtx({ params: { contractId: 'contract-1' }, body }).ctx,
        reply,
      )

      expect(asTagged(result)).toEqual({
        type: 'created',
        payload: { success: true, message: 'Review created successfully', data },
      })
    })

    it('propagates service exceptions without replying', async () => {
      reviewsService.create.mockRejectedValue(new Error('Failed to create review'))

      expect(
        run(controller.create, makeCtx({ params: { contractId: 'contract-1' }, body }).ctx, reply),
      ).rejects.toThrow('Failed to create review')
      expect(reply.Created).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findMe ─────────────────────────
  describe('findMe', () => {
    it('passes the user and the request pagination to the service', async () => {
      await run(controller.findMe, makeCtx({ query: pageQuery() }).ctx, reply)

      expect(reviewsService.findMe).toHaveBeenCalledWith(currentUser.id, 2, 5, 5)
    })

    it('returns the service result as it is', async () => {
      const serviceResult = { success: true, data: { reviews: [{ id: 'review-1' }] } }
      reviewsService.findMe.mockResolvedValue(serviceResult)

      const result = await run(controller.findMe, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual({ type: 'ok', payload: serviceResult })
    })

    it('propagates service exceptions without replying', async () => {
      reviewsService.findMe.mockRejectedValue(new Error('Freelancer not found'))

      expect(run(controller.findMe, makeCtx().ctx, reply)).rejects.toThrow('Freelancer not found')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findByFreelancer ─────────────────────────
  describe('findByFreelancer', () => {
    it('returns 400 when the user id is missing', async () => {
      const result = await run(controller.findByFreelancer, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual(badRequest('User ID is required'))
      expect(reviewsService.findByFreelancer).not.toHaveBeenCalled()
    })

    it('passes the user id and the request pagination to the service', async () => {
      await run(
        controller.findByFreelancer,
        makeCtx({ params: { userId: 'freelancer-user-1' }, query: pageQuery() }).ctx,
        reply,
      )

      expect(reviewsService.findByFreelancer).toHaveBeenCalledWith('freelancer-user-1', 2, 5, 5)
    })

    it('returns the service result as it is', async () => {
      const serviceResult = { success: true, data: { reviews: [] } }
      reviewsService.findByFreelancer.mockResolvedValue(serviceResult)

      const result = await run(
        controller.findByFreelancer,
        makeCtx({ params: { userId: 'freelancer-user-1' } }).ctx,
        reply,
      )

      expect(asTagged(result)).toEqual({ type: 'ok', payload: serviceResult })
    })

    it('propagates service exceptions without replying', async () => {
      reviewsService.findByFreelancer.mockRejectedValue(new Error('Freelancer not found'))

      expect(
        run(controller.findByFreelancer, makeCtx({ params: { userId: 'u' } }).ctx, reply),
      ).rejects.toThrow('Freelancer not found')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findAllByService ─────────────────────────
  describe('findAllByService', () => {
    it('returns 400 when the service id is missing', async () => {
      const result = await run(controller.findAllByService, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual(badRequest('Service ID is required'))
      expect(reviewsService.findAllByService).not.toHaveBeenCalled()
    })

    it('passes the service id and the request pagination to the service', async () => {
      await run(
        controller.findAllByService,
        makeCtx({ params: { serviceId: 'service-1' }, query: pageQuery() }).ctx,
        reply,
      )

      expect(reviewsService.findAllByService).toHaveBeenCalledWith('service-1', 2, 5, 5)
    })

    it('returns the service result as it is', async () => {
      const serviceResult = { success: true, data: { reviews: [] } }
      reviewsService.findAllByService.mockResolvedValue(serviceResult)

      const result = await run(
        controller.findAllByService,
        makeCtx({ params: { serviceId: 'service-1' } }).ctx,
        reply,
      )

      expect(asTagged(result)).toEqual({ type: 'ok', payload: serviceResult })
    })
  })

  // ───────────────────────── findOne ─────────────────────────
  describe('findOne', () => {
    it('returns 400 when the review id is missing', async () => {
      const result = await run(controller.findOne, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual(badRequest('Review ID is required'))
      expect(reviewsService.findOne).not.toHaveBeenCalled()
    })

    it('returns the review itself on success', async () => {
      const review = { id: 'review-1', rating: 5 }
      reviewsService.findOne.mockResolvedValue({ review })

      const result = await run(
        controller.findOne,
        makeCtx({ params: { reviewId: 'review-1' } }).ctx,
        reply,
      )

      expect(reviewsService.findOne).toHaveBeenCalledWith('review-1')
      expect(asTagged(result)).toEqual({ type: 'ok', payload: review })
    })

    it('propagates service exceptions without replying', async () => {
      reviewsService.findOne.mockRejectedValue(new Error('Review not found'))

      expect(
        run(controller.findOne, makeCtx({ params: { reviewId: 'review-1' } }).ctx, reply),
      ).rejects.toThrow('Review not found')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })
})
