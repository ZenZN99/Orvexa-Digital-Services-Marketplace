import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import type { ContextHandler } from 'lykosjs'
import { UserRole } from '../schemas/enums/users.enum'
import type { AuthenticationUser } from '../schemas/user.schema'
import { UsersController } from '../users.controller'
import type { UsersService } from '../users.service'

// ───────────────────────── types ─────────────────────────

type LykosContext = Parameters<ContextHandler>[0]
type LykosReply = Parameters<ContextHandler>[1]

interface ServiceError {
  error: true
  statusCode?: number
  message: string
}

interface Tagged {
  type: string
  payload: unknown
}

interface FakeUsersService {
  findAll: Mock<
    (
      page?: number,
      limit?: number,
      offset?: number,
    ) => Promise<{
      success: true
      safeUsers: unknown[]
      pagination: unknown
    }>
  >

  findOne: Mock<(id: string) => Promise<ServiceError | { success: true; data: unknown }>>

  updateRole: Mock<
    (id: string, role: UserRole) => Promise<ServiceError | { success: true; message: string }>
  >

  block: Mock<
    (adminId: string, userId: string) => Promise<ServiceError | { success: true; message: string }>
  >
}

interface FakeReply {
  OK: Mock<(payload: unknown) => Tagged>
  NotFound: Mock<(payload: unknown) => Tagged>
}

// ───────────────────────── helpers ─────────────────────────

const targetId = 'user-2'

const currentUser = {
  id: 'admin-1',
} as unknown as AuthenticationUser

const makeContext = (
  options: {
    params?: { id?: string }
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
  } as unknown as LykosContext

  return { ctx, json }
}

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

const missingIdPayload = {
  type: 'not-found',
  payload: {
    success: false,
    message: 'User ID is required',
  },
}

// ───────────────────────── tests ─────────────────────────

describe('UsersController', () => {
  let usersService: FakeUsersService
  let fakeReply: FakeReply
  let reply: LykosReply
  let controller: UsersController

  beforeEach(() => {
    usersService = {
      findAll: mock(async (_page?: number, _limit?: number, _offset?: number) => ({
        success: true as const,
        safeUsers: [],
        pagination: {},
      })),

      findOne: mock(async (_id: string) => ({
        success: true as const,
        data: null,
      })),

      updateRole: mock(async (_id: string, _role: UserRole) => ({
        success: true as const,
        message: 'updated',
      })),

      block: mock(async (_adminId: string, _userId: string) => ({
        success: true as const,
        message: 'blocked',
      })),
    }

    fakeReply = {
      OK: tagged('ok'),
      NotFound: tagged('not-found'),
    }

    reply = fakeReply as unknown as LykosReply

    controller = new UsersController(usersService as unknown as UsersService)
  })

  // ───────────────────────── findAll ─────────────────────────

  describe('findAll', () => {
    it('passes the request pagination to the service and returns users', async () => {
      const { ctx } = makeContext({
        query: new URLSearchParams({
          page: '2',
          limit: '20',
        }),
      })

      const safeUsers = [{ id: targetId }]
      const pagination = { total: 1, page: 2, limit: 20 }

      usersService.findAll.mockResolvedValue({
        success: true,
        safeUsers,
        pagination,
      })

      const result = await controller.findAll(ctx, reply)

      expect(usersService.findAll).toHaveBeenCalledWith(2, 20, 20)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          data: {
            users: safeUsers,
            pagination,
          },
        },
      })
    })
  })

  // ───────────────────────── findOne ─────────────────────────

  describe('findOne', () => {
    it('returns 404 when the user id is missing', async () => {
      const { ctx } = makeContext()

      const result = await controller.findOne(ctx, reply)

      expect(asTagged(result)).toEqual(missingIdPayload)
      expect(usersService.findOne).not.toHaveBeenCalled()
    })

    it('passes the user id to the service', async () => {
      const { ctx } = makeContext({
        params: { id: targetId },
      })

      await controller.findOne(ctx, reply)

      expect(usersService.findOne).toHaveBeenCalledWith(targetId)
    })

    it('returns the service result on success', async () => {
      const data = { id: targetId }

      usersService.findOne.mockResolvedValue({
        success: true,
        data,
      })

      const { ctx } = makeContext({
        params: { id: targetId },
      })

      const result = await controller.findOne(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          data,
        },
      })
    })

    it('returns the service error fields through OK', async () => {
      usersService.findOne.mockResolvedValue({
        error: true,
        message: 'User not found',
      })

      const { ctx } = makeContext({
        params: { id: targetId },
      })

      const result = await controller.findOne(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: undefined,
          data: undefined,
        },
      })
    })
  })

  // ───────────────────────── updateRole ─────────────────────────

  describe('updateRole', () => {
    const body = {
      role: UserRole.SUPPORT,
    }

    it('returns 404 when the user id is missing', async () => {
      const { ctx } = makeContext({ body })

      const result = await controller.updateRole(ctx, reply)

      expect(asTagged(result)).toEqual(missingIdPayload)
      expect(usersService.updateRole).not.toHaveBeenCalled()
    })

    it('passes the user id and parsed role to the service', async () => {
      const { ctx, json } = makeContext({
        params: { id: targetId },
        body,
      })

      await controller.updateRole(ctx, reply)

      expect(json).toHaveBeenCalledTimes(1)
      expect(usersService.updateRole).toHaveBeenCalledWith(targetId, UserRole.SUPPORT)
    })

    it('returns the service result through OK after updating the role', async () => {
      usersService.updateRole.mockResolvedValue({
        success: true,
        message: 'User role updated successfully',
      })

      const { ctx } = makeContext({
        params: { id: targetId },
        body,
      })

      const result = await controller.updateRole(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          message: 'User role updated successfully',
        },
      })
    })

    it('returns service error fields through OK when the service reports statusCode 404', async () => {
      usersService.updateRole.mockResolvedValue({
        error: true,
        statusCode: 404,
        message: 'User not found',
      })

      const { ctx } = makeContext({
        params: { id: targetId },
        body,
      })

      const result = await controller.updateRole(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: undefined,
          message: 'User not found',
        },
      })
    })

    it('returns service error fields through OK for other service errors', async () => {
      usersService.updateRole.mockResolvedValue({
        error: true,
        statusCode: 400,
        message: 'Invalid user role',
      })

      const { ctx } = makeContext({
        params: { id: targetId },
        body,
      })

      const result = await controller.updateRole(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: undefined,
          message: 'Invalid user role',
        },
      })
    })
  })

  // ───────────────────────── block ─────────────────────────

  describe('block', () => {
    it('returns 404 when the user id is missing', async () => {
      const { ctx } = makeContext()

      const result = await controller.block(ctx, reply)

      expect(asTagged(result)).toEqual(missingIdPayload)
      expect(usersService.block).not.toHaveBeenCalled()
    })

    it('passes the admin id and target user id to the service', async () => {
      const { ctx } = makeContext({
        params: { id: targetId },
      })

      await controller.block(ctx, reply)

      expect(usersService.block).toHaveBeenCalledWith(currentUser.id, targetId)
    })

    it('returns service error fields through OK when the service reports an error', async () => {
      usersService.block.mockResolvedValue({
        error: true,
        message: 'User not found',
      })

      const { ctx } = makeContext({
        params: { id: targetId },
      })

      const result = await controller.block(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: undefined,
          message: 'User not found',
        },
      })
    })

    it('returns 200 after blocking the user', async () => {
      usersService.block.mockResolvedValue({
        success: true,
        message: 'User blocked successfully',
      })

      const { ctx } = makeContext({
        params: { id: targetId },
      })

      const result = await controller.block(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          message: 'User blocked successfully',
        },
      })
    })
  })
})
