import { afterEach, beforeEach, describe, expect, it, mock, spyOn, type Mock } from 'bun:test'
import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
  Validator,
} from 'lykosjs'
import { sequelize } from '../../../config/db/sequelize'
import { redisManager } from '../../../config/instances/redis-instance'
import { buildPagination } from '../../../utilities/pagination'
import type { ContractSchema } from '../../contracts/schemas/contract.schema'
import { ContractStatus } from '../../contracts/schemas/enums/contract.enum'
import type { FreelancerSchema } from '../../freelancers/schemas/freelancer.schema'
import type { NotificationsService } from '../../notifications/notifications.service'
import { NotificationType } from '../../notifications/schemas/enums/notification.enum'
import { PaymentStatus } from '../../payments/schemas/enums/payment.enum'
import type { PaymentSchema } from '../../payments/schemas/payment.schema'
import type { ServiceSchema } from '../../services/schemas/service.schema'
import type { UserSchema } from '../../users/schemas/user.schema'
import { CreateReviewRule } from '../rules/create'
import { ReviewsService } from '../reviews.service'
import type { ReviewSchema } from '../schemas/review.schema'

// ───────────────────────── types ─────────────────────────

interface FakeTransaction {
  commit: Mock<() => Promise<void>>
  rollback: Mock<() => Promise<void>>
  LOCK: { UPDATE: string }
}

interface FakeContract {
  id: string
  orderId: string
  serviceId: string
  freelancerId: string
  status: ContractStatus
}

interface FakeReviewSchema {
  findOne: Mock<(options: unknown) => Promise<unknown>>
  create: Mock<(data: unknown, options: unknown) => Promise<{ id: string; serviceId: string }>>
  findAll: Mock<(options: unknown) => Promise<{ rating: number }[]>>
  findAndCountAll: Mock<(options: unknown) => Promise<{ rows: unknown[]; count: number }>>
  findByPk: Mock<(id: string, options?: unknown) => Promise<unknown>>
}

interface FakeContractSchema {
  findOne: Mock<(options: unknown) => Promise<FakeContract | null>>
}

interface FakeUserSchema {
  findByPk: Mock<
    (
      id: string,
      options?: unknown,
    ) => Promise<{ id: string; firstName: string; lastName: string } | null>
  >
}

interface FakePaymentSchema {
  findOne: Mock<(options: unknown) => Promise<{ id: string } | null>>
}

interface FakeServiceSchema {
  update: Mock<(values: unknown, options: unknown) => Promise<[number]>>
}

interface FakeFreelancerSchema {
  findByPk: Mock<(id: string, options?: unknown) => Promise<{ id: string; userId: string } | null>>
  findOne: Mock<(options: unknown) => Promise<{ id: string } | null>>
  update: Mock<(values: unknown, options: unknown) => Promise<[number]>>
}

interface FakeNotificationsService {
  create: Mock<(data: unknown) => Promise<void>>
}

// ───────────────────────── helpers ─────────────────────────

const clientId = 'client-1'
const contractId = 'contract-1'
const serviceId = 'service-1'
const freelancerId = 'freelancer-1'
const freelancerUserId = 'freelancer-user-1'

const validBody = { rating: 5, comment: 'Great service, thank you!' }

const makeContract = (overrides: Partial<FakeContract> = {}): FakeContract => ({
  id: contractId,
  orderId: 'order-1',
  serviceId,
  freelancerId,
  status: ContractStatus.COMPLETED,
  ...overrides,
})

const plain = (value: unknown): unknown => value

// Resolves with the thrown value (or null) so we can inspect it.
const captureError = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => null,
    (error: unknown) => error,
  )

// ───────────────────────── tests ─────────────────────────

describe('ReviewsService', () => {
  let transaction: FakeTransaction
  let transactionSpy: Mock<(...args: unknown[]) => Promise<FakeTransaction>>
  let validateSpy: Mock<(...args: unknown[]) => unknown>
  let errorSpy: Mock<typeof console.error>
  let getJSONSpy: Mock<(key: string) => Promise<unknown>>
  let setSpy: Mock<(key: string, value: unknown, ttl?: number) => Promise<unknown>>
  let store: Map<string, unknown>

  let reviewSchema: FakeReviewSchema
  let contractSchema: FakeContractSchema
  let userSchema: FakeUserSchema
  let paymentSchema: FakePaymentSchema
  let serviceSchema: FakeServiceSchema
  let freelancerSchema: FakeFreelancerSchema
  let notificationsService: FakeNotificationsService
  let service: ReviewsService

  beforeEach(() => {
    transaction = {
      commit: mock(async (): Promise<void> => {}),
      rollback: mock(async (): Promise<void> => {}),
      LOCK: { UPDATE: 'UPDATE' },
    }

    // `sequelize` and `redisManager` are module singletons used directly by the service.
    transactionSpy = spyOn(sequelize, 'transaction') as unknown as Mock<
      (...args: unknown[]) => Promise<FakeTransaction>
    >
    transactionSpy.mockResolvedValue(transaction)

    store = new Map<string, unknown>()
    getJSONSpy = spyOn(redisManager, 'getJSON') as unknown as typeof getJSONSpy
    getJSONSpy.mockImplementation(async (key: string) => store.get(key) ?? null)
    setSpy = spyOn(redisManager, 'set') as unknown as typeof setSpy
    setSpy.mockImplementation(async (key: string, value: unknown) => {
      store.set(key, value)
      return 'OK'
    })

    validateSpy = spyOn(Validator, 'validate') as unknown as Mock<(...args: unknown[]) => unknown>
    validateSpy.mockImplementation((body: unknown) => ({ valid: true, data: body }))

    errorSpy = spyOn(console, 'error').mockImplementation(() => {})

    reviewSchema = {
      findOne: mock(async (_options: unknown): Promise<unknown> => null),
      create: mock(async (_data: unknown, _options: unknown) => ({
        id: 'review-1',
        serviceId,
      })),
      findAll: mock(async (_options: unknown) => [{ rating: 5 }]),
      findAndCountAll: mock(async (_options: unknown) => ({
        rows: [{ id: 'review-1' }] as unknown[],
        count: 1,
      })),
      findByPk: mock(
        async (_id: string, _options?: unknown): Promise<unknown> => ({
          id: 'review-1',
        }),
      ),
    }
    contractSchema = {
      findOne: mock(async (_options: unknown): Promise<FakeContract | null> => makeContract()),
    }
    userSchema = {
      findByPk: mock(async (_id: string, _options?: unknown) => ({
        id: clientId,
        firstName: 'Ann',
        lastName: 'Lee',
      })),
    }
    paymentSchema = {
      findOne: mock(
        async (_options: unknown): Promise<{ id: string } | null> => ({
          id: 'payment-1',
        }),
      ),
    }
    serviceSchema = {
      update: mock(async (_values: unknown, _options: unknown): Promise<[number]> => [1]),
    }
    freelancerSchema = {
      findByPk: mock(async (_id: string, _options?: unknown) => ({
        id: freelancerId,
        userId: freelancerUserId,
      })),
      findOne: mock(
        async (_options: unknown): Promise<{ id: string } | null> => ({
          id: freelancerId,
        }),
      ),
      update: mock(async (_values: unknown, _options: unknown): Promise<[number]> => [1]),
    }
    notificationsService = {
      create: mock(async (_data: unknown): Promise<void> => {}),
    }

    service = new ReviewsService(
      reviewSchema as unknown as typeof ReviewSchema,
      contractSchema as unknown as typeof ContractSchema,
      userSchema as unknown as typeof UserSchema,
      paymentSchema as unknown as typeof PaymentSchema,
      serviceSchema as unknown as typeof ServiceSchema,
      freelancerSchema as unknown as typeof FreelancerSchema,
      notificationsService as unknown as NotificationsService,
    )
  })

  afterEach(() => {
    transactionSpy.mockRestore()
    validateSpy.mockRestore()
    errorSpy.mockRestore()
    getJSONSpy.mockRestore()
    setSpy.mockRestore()
  })

  // Every failure inside `create` rolls back and is wrapped in an
  // InternalServerErrorException whose `cause` is the original error.
  const expectWrapped = async (cause: unknown) => {
    const error = await captureError(service.create(clientId, contractId, validBody))

    expect(error).toBeInstanceOf(InternalServerErrorException)
    expect((error as Error).cause).toBeInstanceOf(cause as never)
    expect(transaction.rollback).toHaveBeenCalled()
    expect(transaction.commit).not.toHaveBeenCalled()
    expect(reviewSchema.create).not.toHaveBeenCalled()
  }

  // ───────────────────────── create ─────────────────────────
  describe('create', () => {
    it("locks the client's contract inside the transaction", async () => {
      await service.create(clientId, contractId, validBody)

      expect(contractSchema.findOne).toHaveBeenCalledWith({
        where: { id: contractId, clientId },
        transaction,
        lock: 'UPDATE',
      })
    })

    it('wraps a NotFoundException when the contract is not found', async () => {
      contractSchema.findOne.mockResolvedValue(null)

      await expectWrapped(NotFoundException)
    })

    it('wraps a NotFoundException when the client is not found', async () => {
      userSchema.findByPk.mockResolvedValue(null)

      await expectWrapped(NotFoundException)
    })

    it('wraps a BadRequestException when the contract is not completed', async () => {
      contractSchema.findOne.mockResolvedValue(makeContract({ status: ContractStatus.DELIVERED }))

      await expectWrapped(BadRequestException)
    })

    it('wraps a BadRequestException when the contract was already reviewed', async () => {
      reviewSchema.findOne.mockResolvedValue({ id: 'existing-review' })

      await expectWrapped(BadRequestException)

      expect(reviewSchema.findOne).toHaveBeenCalledWith({
        where: { contractId },
        transaction,
        lock: 'UPDATE',
      })
    })

    it('wraps a BadRequestException when there is no completed payment', async () => {
      paymentSchema.findOne.mockResolvedValue(null)

      await expectWrapped(BadRequestException)

      expect(paymentSchema.findOne).toHaveBeenCalledWith({
        where: { orderId: 'order-1', userId: clientId, status: PaymentStatus.COMPLETED },
        transaction,
      })
    })

    it('wraps an UnprocessableEntityException when the validation fails', async () => {
      validateSpy.mockReturnValue({ valid: false, errors: { rating: ['Invalid'] } })

      await expectWrapped(UnprocessableEntityException)

      expect(validateSpy).toHaveBeenCalledWith(validBody, CreateReviewRule)
    })

    it('rolls back when the freelancer is not found after the review was written', async () => {
      freelancerSchema.findByPk.mockResolvedValue(null)

      const error = await captureError(service.create(clientId, contractId, validBody))

      expect(error).toBeInstanceOf(InternalServerErrorException)
      expect((error as Error).cause).toBeInstanceOf(NotFoundException)
      expect(transaction.rollback).toHaveBeenCalled()
      expect(transaction.commit).not.toHaveBeenCalled()
    })

    it('creates the review from the contract and the validated data', async () => {
      await service.create(clientId, contractId, validBody)

      expect(reviewSchema.create).toHaveBeenCalledWith(
        {
          serviceId,
          clientId,
          contractId,
          freelancerId,
          rating: 5,
          comment: 'Great service, thank you!',
        },
        { transaction },
      )
    })

    it('defaults the comment to null', async () => {
      validateSpy.mockReturnValue({ valid: true, data: { rating: 4 } })

      await service.create(clientId, contractId, { rating: 4, comment: null })

      expect(reviewSchema.create).toHaveBeenCalledWith(
        expect.objectContaining({ rating: 4, comment: null }),
        { transaction },
      )
    })

    it('recalculates the service and freelancer rating statistics', async () => {
      reviewSchema.findAll.mockResolvedValue([{ rating: 5 }, { rating: 4 }])

      await service.create(clientId, contractId, validBody)

      expect(serviceSchema.update).toHaveBeenCalledWith(
        { ratingCount: 2, ratingAverage: 4.5 },
        { where: { id: serviceId }, transaction },
      )
      expect(freelancerSchema.update).toHaveBeenCalledWith(
        { ratingCount: 2, ratingAverage: 4.5 },
        { where: { id: freelancerId }, transaction },
      )
    })

    it('commits once and returns the created review', async () => {
      const review = { id: 'review-9', serviceId }
      reviewSchema.create.mockResolvedValue(review)

      const result = await service.create(clientId, contractId, validBody)

      expect(transaction.commit).toHaveBeenCalledTimes(1)
      expect(transaction.rollback).not.toHaveBeenCalled()
      expect(plain(result)).toEqual({
        success: true,
        message: 'Review created successfully',
        data: review,
      })
    })

    it('invalidates the service and freelancer list caches after the commit', async () => {
      await service.create(clientId, contractId, validBody)

      expect(store.has(`reviews:version:service:${serviceId}`)).toBe(true)
      expect(store.has(`reviews:version:freelancer:${freelancerId}`)).toBe(true)
      expect(setSpy.mock.invocationCallOrder[0]).toBeGreaterThan(
        transaction.commit.mock.invocationCallOrder[0] ?? 0,
      )
    })

    it('notifies the freelancer after the commit', async () => {
      await service.create(clientId, contractId, validBody)

      expect(notificationsService.create).toHaveBeenCalledTimes(1)
      expect(notificationsService.create).toHaveBeenCalledWith({
        senderId: clientId,
        receiverId: freelancerUserId,
        targetId: 'review-1',
        type: NotificationType.REVIEW_CREATED,
        message: 'A client Ann Lee has reviewed your service.',
        link: `/service/${serviceId}`,
      })
    })

    it("doesn't fail when the cache invalidation throws after the commit", async () => {
      setSpy.mockRejectedValue(new Error('redis down'))

      const result = await service.create(clientId, contractId, validBody)

      expect(plain(result)).toMatchObject({ success: true })
      expect(transaction.commit).toHaveBeenCalledTimes(1)
      expect(transaction.rollback).not.toHaveBeenCalled()
      expect(errorSpy).toHaveBeenCalledWith(
        'Failed to invalidate reviews cache:',
        expect.any(Error),
      )
      expect(notificationsService.create).toHaveBeenCalledTimes(1)
    })

    it("doesn't fail or roll back when the notification throws after the commit", async () => {
      notificationsService.create.mockRejectedValue(new Error('notification down'))

      const result = await service.create(clientId, contractId, validBody)

      expect(plain(result)).toMatchObject({ success: true })
      expect(transaction.commit).toHaveBeenCalledTimes(1)
      expect(transaction.rollback).not.toHaveBeenCalled()
      expect(errorSpy).toHaveBeenCalledWith(
        'Failed to create review notification:',
        expect.any(Error),
      )
    })

    it('rolls back and wraps the error when a write fails before the commit', async () => {
      reviewSchema.create.mockRejectedValue(new Error('db down'))

      const error = await captureError(service.create(clientId, contractId, validBody))

      expect(error).toBeInstanceOf(InternalServerErrorException)
      expect(transaction.rollback).toHaveBeenCalledTimes(1)
      expect(transaction.commit).not.toHaveBeenCalled()
    })

    it.todo(
      'rethrows NotFoundException / BadRequestException / UnprocessableEntityException as is and rolls back only once (today every business error becomes a 500 and the rollback runs twice)',
    )
  })

  // ───────────────────────── findMe / findByFreelancer ─────────────────────────
  // Both methods share the same implementation, so they're covered together.
  const freelancerLists = ['findMe', 'findByFreelancer'] as const

  for (const name of freelancerLists) {
    describe(name, () => {
      it('throws NotFoundException when the user is not a freelancer', async () => {
        freelancerSchema.findOne.mockResolvedValue(null)

        const error = await captureError(service[name]('user-1'))

        expect(error).toBeInstanceOf(NotFoundException)
        expect(freelancerSchema.findOne).toHaveBeenCalledWith({
          where: { userId: 'user-1' },
          attributes: ['id'],
        })
        expect(reviewSchema.findAndCountAll).not.toHaveBeenCalled()
      })

      it("loads the freelancer's reviews with pagination and caches the page", async () => {
        const rows = [{ id: 'review-1' }]
        reviewSchema.findAndCountAll.mockResolvedValue({ rows, count: 12 })

        const result = await service[name]('user-1', 2, 5, 5)

        expect(reviewSchema.findAndCountAll).toHaveBeenCalledWith(
          expect.objectContaining({
            order: [['createdAt', 'DESC']],
            limit: 5,
            offset: 5,
          }),
        )
        expect(plain(result)).toEqual({
          success: true,
          data: { reviews: rows, pagination: buildPagination(12, 2, 5) },
        })
        expect(setSpy).toHaveBeenCalledWith(
          `reviews:freelancer:${freelancerId}:v0:2:5`,
          { reviews: rows, pagination: buildPagination(12, 2, 5) },
          300,
        )
      })

      it('uses the default page and limit', async () => {
        await service[name]('user-1')

        expect(reviewSchema.findAndCountAll).toHaveBeenCalledWith(
          expect.objectContaining({ limit: 10, offset: 0 }),
        )
      })

      it('serves the second call from the cache with the same shape', async () => {
        const miss = await service[name]('user-1', 1, 10, 0)
        const hit = await service[name]('user-1', 1, 10, 0)

        expect(reviewSchema.findAndCountAll).toHaveBeenCalledTimes(1)
        expect(JSON.stringify(hit)).toBe(JSON.stringify(miss))
      })

      it('ignores a cached value that is not a reviews page', async () => {
        store.set(`reviews:freelancer:${freelancerId}:v0:1:10`, { unexpected: true })

        await service[name]('user-1', 1, 10, 0)

        expect(reviewSchema.findAndCountAll).toHaveBeenCalledTimes(1)
      })

      it('reads the cache under the current version of the freelancer', async () => {
        store.set(`reviews:version:freelancer:${freelancerId}`, { v: 'abc' })

        await service[name]('user-1', 1, 10, 0)

        expect(setSpy).toHaveBeenCalledWith(
          `reviews:freelancer:${freelancerId}:vabc:1:10`,
          expect.anything(),
          300,
        )
      })
    })
  }

  // ───────────────────────── findAllByService ─────────────────────────
  describe('findAllByService', () => {
    it("loads the service's reviews with pagination and caches the page", async () => {
      const rows = [{ id: 'review-1' }]
      reviewSchema.findAndCountAll.mockResolvedValue({ rows, count: 12 })

      const result = await service.findAllByService(serviceId, 2, 5, 5)

      expect(reviewSchema.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { serviceId },
          order: [['createdAt', 'DESC']],
          limit: 5,
          offset: 5,
        }),
      )
      expect(plain(result)).toEqual({
        success: true,
        data: { reviews: rows, pagination: buildPagination(12, 2, 5) },
      })
      expect(setSpy).toHaveBeenCalledWith(
        `reviews:service:${serviceId}:v0:2:5`,
        { reviews: rows, pagination: buildPagination(12, 2, 5) },
        300,
      )
    })

    it('serves the second call from the cache with the same shape', async () => {
      const miss = await service.findAllByService(serviceId, 1, 10, 0)
      const hit = await service.findAllByService(serviceId, 1, 10, 0)

      expect(reviewSchema.findAndCountAll).toHaveBeenCalledTimes(1)
      expect(JSON.stringify(hit)).toBe(JSON.stringify(miss))
    })

    it('misses the cache again once the service version changes', async () => {
      await service.findAllByService(serviceId, 1, 10, 0)

      store.set(`reviews:version:service:${serviceId}`, { v: 'new-version' })
      await service.findAllByService(serviceId, 1, 10, 0)

      expect(reviewSchema.findAndCountAll).toHaveBeenCalledTimes(2)
    })
  })

  // ───────────────────────── findOne ─────────────────────────
  describe('findOne', () => {
    it('throws NotFoundException when the review does not exist', async () => {
      reviewSchema.findByPk.mockResolvedValue(null)

      const error = await captureError(service.findOne('review-1'))

      expect(error).toBeInstanceOf(NotFoundException)
      expect(setSpy).not.toHaveBeenCalled()
    })

    it('returns the review under `review` and caches it', async () => {
      const review = { id: 'review-1' }
      reviewSchema.findByPk.mockResolvedValue(review)

      const result = await service.findOne('review-1')

      expect(plain(result)).toEqual({ review })
      expect(setSpy).toHaveBeenCalledWith('review:review-1', review, 300)
    })

    it('exposes `review` on both the database and the cache path', async () => {
      const miss = await service.findOne('review-1')
      const hit = await service.findOne('review-1')

      expect(reviewSchema.findByPk).toHaveBeenCalledTimes(1)
      expect('review' in miss).toBe(true)
      expect('review' in hit).toBe(true)
    })
  })
})
