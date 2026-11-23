import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import type { ContextHandler } from 'lykosjs'
import { buildPagination } from '../../../utilities/pagination'
import type { AuthenticationUser } from '../../users/schemas/user.schema'
import { UserVerificationStatus } from '../schemas/enums/user-verification.enum'
import { UserVerificationsController } from '../user-verifications.controller'
import type { UserVerificationsService } from '../user-verifications.service'

// ───────────────────────── types ─────────────────────────

type Context = Parameters<ContextHandler>[0]
type Reply = Parameters<ContextHandler>[1]

interface Tagged {
  type: string
  payload: unknown
}

interface FakeUserVerificationsService {
  create: Mock<
    (
      userId: string,
      formData: FormData,
    ) => Promise<{
      type: 'created' | 'resubmitted'
      data: unknown
    }>
  >
  findPending: Mock<
    (
      page?: number,
      limit?: number,
      offset?: number,
    ) => Promise<{
      verifications: unknown[]
      total: number
    }>
  >
  tryAgain: Mock<(userId: string) => Promise<{ data: unknown }>>
  update: Mock<
    (
      adminId: string,
      verificationId: string,
      body: {
        status: UserVerificationStatus | null
        rejectionReason: string | null
      },
    ) => Promise<{ data: unknown }>
  >
}

interface FakeReply {
  OK: Mock<(payload: unknown) => Tagged>
  Created: Mock<(payload: unknown) => Tagged>
  NotFound: Mock<(payload: unknown) => Tagged>
}

// ───────────────────────── helpers ─────────────────────────

const verificationId = 'verification-1'

const currentUser = {
  id: 'user-1',
} as unknown as AuthenticationUser

const makeContext = (
  options: {
    params?: { verificationId?: string }
    query?: URLSearchParams
    body?: unknown
  } = {},
) => {
  const formData = new FormData()
  const json = mock(async (): Promise<unknown> => options.body)
  const readFormData = mock(async (): Promise<FormData> => formData)

  const ctx = {
    user: currentUser,
    params: options.params ?? {},
    query: options.query ?? new URLSearchParams(),
    json,
    formData: readFormData,
  } as unknown as Context

  return { ctx, json, readFormData, formData }
}

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

// ───────────────────────── tests ─────────────────────────

describe('UserVerificationsController', () => {
  let userVerificationsService: FakeUserVerificationsService
  let fakeReply: FakeReply
  let reply: Reply
  let controller: UserVerificationsController

  beforeEach(() => {
    userVerificationsService = {
      create: mock(
        async (
          _userId: string,
          _formData: FormData,
        ): Promise<{
          type: 'created' | 'resubmitted'
          data: unknown
        }> => ({
          type: 'created',
          data: null,
        }),
      ),

      findPending: mock(
        async (
          _page?: number,
          _limit?: number,
          _offset?: number,
        ): Promise<{
          verifications: unknown[]
          total: number
        }> => ({
          verifications: [],
          total: 0,
        }),
      ),

      tryAgain: mock(
        async (_userId: string): Promise<{ data: unknown }> => ({
          data: null,
        }),
      ),

      update: mock(
        async (
          _adminId: string,
          _verificationId: string,
          _body: {
            status: UserVerificationStatus | null
            rejectionReason: string | null
          },
        ): Promise<{ data: unknown }> => ({
          data: null,
        }),
      ),
    }

    fakeReply = {
      OK: tagged('ok'),
      Created: tagged('created'),
      NotFound: tagged('not-found'),
    }

    reply = fakeReply as unknown as Reply

    controller = new UserVerificationsController(
      userVerificationsService as unknown as UserVerificationsService,
    )
  })

  // ───────────────────────── create ─────────────────────────

  describe('create', () => {
    it('passes the authenticated user id and form data to the service', async () => {
      const { ctx, readFormData, formData } = makeContext()

      await controller.create(ctx, reply)

      expect(readFormData).toHaveBeenCalledTimes(1)
      expect(userVerificationsService.create).toHaveBeenCalledWith(currentUser.id, formData)
    })

    it('returns 201 when a new verification request is submitted', async () => {
      const data = { id: verificationId }

      userVerificationsService.create.mockResolvedValue({
        type: 'created',
        data,
      })

      const result = await controller.create(makeContext().ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'created',
        payload: {
          success: true,
          message: 'Verification request submitted successfully.',
          data,
        },
      })

      expect(fakeReply.Created).toHaveBeenCalledTimes(1)
      expect(fakeReply.OK).not.toHaveBeenCalled()
    })

    it('returns 200 when a verification request is resubmitted', async () => {
      const data = { id: verificationId }

      userVerificationsService.create.mockResolvedValue({
        type: 'resubmitted',
        data,
      })

      const result = await controller.create(makeContext().ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          message: 'Verification request resubmitted successfully',
          data,
        },
      })

      expect(fakeReply.OK).toHaveBeenCalledTimes(1)
      expect(fakeReply.Created).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findPending ─────────────────────────

  describe('findPending', () => {
    it('passes pagination to the service and returns paginated verifications', async () => {
      const { ctx } = makeContext({
        query: new URLSearchParams({
          page: '2',
          limit: '5',
        }),
      })

      const verifications = [{ id: verificationId }]

      userVerificationsService.findPending.mockResolvedValue({
        verifications,
        total: 12,
      })

      const result = await controller.findPending(ctx, reply)

      expect(userVerificationsService.findPending).toHaveBeenCalledWith(2, 5, 5)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          data: {
            verifications,
            pagination: buildPagination(12, 2, 5),
          },
        },
      })
    })

    it('uses default pagination when no query parameters are provided', async () => {
      const { ctx } = makeContext()

      await controller.findPending(ctx, reply)

      expect(userVerificationsService.findPending).toHaveBeenCalledWith(1, 10, 0)
    })
  })

  // ───────────────────────── tryAgain ─────────────────────────

  describe('tryAgain', () => {
    it('passes the authenticated user id to the service', async () => {
      const { ctx } = makeContext()

      await controller.tryAgain(ctx, reply)

      expect(userVerificationsService.tryAgain).toHaveBeenCalledWith(currentUser.id)
    })

    it('returns the resubmitted verification data', async () => {
      const data = { id: verificationId }

      userVerificationsService.tryAgain.mockResolvedValue({ data })

      const result = await controller.tryAgain(makeContext().ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          data,
        },
      })

      expect(fakeReply.OK).toHaveBeenCalledTimes(1)
    })
  })

  // ───────────────────────── update ─────────────────────────

  describe('update', () => {
    const body = {
      status: UserVerificationStatus.REJECTED,
      rejectionReason: 'Blurry photo',
    }

    it('returns 404 when the verification id is missing', async () => {
      const { ctx, json } = makeContext({ body })

      const result = await controller.update(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'not-found',
        payload: {
          success: false,
          message: 'Verification ID is required',
        },
      })

      expect(fakeReply.NotFound).toHaveBeenCalledTimes(1)
      expect(json).not.toHaveBeenCalled()
      expect(userVerificationsService.update).not.toHaveBeenCalled()
    })

    it('parses the request body and passes it with the admin and verification ids to the service', async () => {
      const { ctx, json } = makeContext({
        params: { verificationId },
        body,
      })

      await controller.update(ctx, reply)

      expect(json).toHaveBeenCalledTimes(1)
      expect(userVerificationsService.update).toHaveBeenCalledWith(
        currentUser.id,
        verificationId,
        body,
      )
    })

    it('returns the reviewed verification data', async () => {
      const data = { id: verificationId }

      userVerificationsService.update.mockResolvedValue({ data })

      const result = await controller.update(
        makeContext({
          params: { verificationId },
          body,
        }).ctx,
        reply,
      )

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          message: 'Verification request reviewed successfully.',
          data,
        },
      })

      expect(fakeReply.OK).toHaveBeenCalledTimes(1)
    })
  })
})
