import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import type { ContextHandler } from 'lykosjs'
import type { AuthenticationUser } from '../../users/schemas/user.schema'
import { NotificationsController } from '../notifications.controller'
import type { NotificationsService } from '../notifications.service'
import { NotificationType } from '../schemas/enums/notification.enum'

// ───────────────────────── types ─────────────────────────

type HandlerCtx = Parameters<ContextHandler>[0]
type HandlerReply = Parameters<ContextHandler>[1]

interface CreateNotificationBody {
  senderId: string
  receiverId: string
  targetId?: string | null
  type: NotificationType
  message: string
  link?: string | null
}

interface FakeNotificationsService {
  create: Mock<
    (
      data: CreateNotificationBody,
    ) => Promise<{ success: true; message: string; data: unknown } | undefined>
  >
  findMe: Mock<(currentUser: AuthenticationUser) => Promise<{ success: boolean; data: unknown }>>
  markAsRead: Mock<
    (
      currentUser: AuthenticationUser,
      notificationId: string,
    ) => Promise<{ success: boolean; message: string; data: unknown }>
  >
  markAllAsRead: Mock<
    (currentUser: AuthenticationUser) => Promise<{ success: boolean; message: string }>
  >
  delete: Mock<
    (
      currentUser: AuthenticationUser,
      notificationId: string,
    ) => Promise<{ success: boolean; message: string }>
  >
}

interface Tagged {
  type: string
  payload: unknown
}

interface FakeReply {
  OK: Mock<(payload: unknown) => Tagged>
  Created: Mock<(payload: unknown) => Tagged>
  BadRequest: Mock<(payload: unknown) => Tagged>
}

// ───────────────────────── helpers ─────────────────────────

const notificationId = 'notification-1'

const currentUser = { id: 'user-1' } as unknown as AuthenticationUser

const makeCtx = (options: { params?: { notificationId?: string }; body?: unknown } = {}) => {
  const json = mock(async (): Promise<unknown> => options.body)
  const ctx = {
    user: currentUser,
    params: options.params ?? {},
    json,
  }
  return { ctx, json }
}

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

const run = (handler: ContextHandler, ctx: object, reply: FakeReply) =>
  handler(ctx as unknown as HandlerCtx, reply as unknown as HandlerReply)

const missingIdPayload = {
  success: false,
  message: 'Notification ID is required',
}

// ───────────────────────── tests ─────────────────────────

describe('NotificationsController', () => {
  let notificationsService: FakeNotificationsService
  let reply: FakeReply
  let controller: NotificationsController

  beforeEach(() => {
    notificationsService = {
      create: mock(async () => ({
        success: true as const,
        message: 'created',
        data: null as unknown,
      })),
      findMe: mock(async () => ({ success: true, data: [] as unknown })),
      markAsRead: mock(async () => ({
        success: true,
        message: 'read',
        data: null as unknown,
      })),
      markAllAsRead: mock(async () => ({ success: true, message: 'all read' })),
      delete: mock(async () => ({ success: true, message: 'deleted' })),
    }

    reply = {
      OK: tagged('ok'),
      Created: tagged('created'),
      BadRequest: tagged('bad-request'),
    }

    controller = new NotificationsController(
      notificationsService as unknown as NotificationsService,
    )
  })

  // ───────────────────────── create ─────────────────────────
  describe('create', () => {
    const body: CreateNotificationBody = {
      senderId: 'sender-1',
      receiverId: 'receiver-1',
      targetId: 'target-1',
      type: NotificationType.CONTRACT_MESSAGE,
      message: 'You have a new message.',
      link: '/contract/contract-1',
    }

    it('passes the parsed body to the service and returns 201 with its result', async () => {
      const data = { id: notificationId }
      notificationsService.create.mockResolvedValue({
        success: true,
        message: 'Notification created successfully',
        data,
      })
      const { ctx, json } = makeCtx({ body })

      const result = await run(controller.create, ctx, reply)

      expect(json).toHaveBeenCalledTimes(1)
      expect(notificationsService.create).toHaveBeenCalledWith(body)
      expect(asTagged(result)).toEqual({
        type: 'created',
        payload: {
          success: true,
          message: 'Notification created successfully',
          data,
        },
      })
    })

    it("doesn't crash when the service skips creation (sender is the receiver)", async () => {
      notificationsService.create.mockResolvedValue(undefined)

      await run(controller.create, makeCtx({ body }).ctx, reply)

      expect(reply.Created).toHaveBeenCalledTimes(1)
      expect(reply.Created).toHaveBeenCalledWith({
        success: undefined,
        message: undefined,
        data: undefined,
      })
    })

    it('propagates service exceptions without replying', async () => {
      notificationsService.create.mockRejectedValue(new Error('boom'))

      expect(run(controller.create, makeCtx({ body }).ctx, reply)).rejects.toThrow('boom')
      expect(reply.Created).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── findMe ─────────────────────────
  describe('findMe', () => {
    it("returns the current user's notifications", async () => {
      const data = [{ id: notificationId }]
      notificationsService.findMe.mockResolvedValue({ success: true, data })

      const result = await run(controller.findMe, makeCtx().ctx, reply)

      expect(notificationsService.findMe).toHaveBeenCalledWith(currentUser)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: { success: true, data },
      })
    })

    it('responds with 200 (OK) instead of 201 (Created)', async () => {
      await run(controller.findMe, makeCtx().ctx, reply)

      expect(reply.OK).toHaveBeenCalledTimes(1)
      expect(reply.Created).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── markAsRead ─────────────────────────
  describe('markAsRead', () => {
    it('returns 400 when the notification id is missing', async () => {
      const result = await run(controller.markAsRead, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual({ type: 'bad-request', payload: missingIdPayload })
      expect(notificationsService.markAsRead).not.toHaveBeenCalled()
    })

    it('returns the updated notification on success', async () => {
      const data = { id: notificationId, isRead: true }
      notificationsService.markAsRead.mockResolvedValue({
        success: true,
        message: 'Notification marked as read successfully',
        data,
      })

      const result = await run(
        controller.markAsRead,
        makeCtx({ params: { notificationId } }).ctx,
        reply,
      )

      expect(notificationsService.markAsRead).toHaveBeenCalledWith(currentUser, notificationId)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          message: 'Notification marked as read successfully',
          data,
        },
      })
    })

    it('propagates service exceptions without replying', async () => {
      notificationsService.markAsRead.mockRejectedValue(new Error('Notification not found'))

      expect(
        run(controller.markAsRead, makeCtx({ params: { notificationId } }).ctx, reply),
      ).rejects.toThrow('Notification not found')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })

  // ───────────────────────── markAllAsRead ─────────────────────────
  describe('markAllAsRead', () => {
    it('marks all notifications as read for the current user', async () => {
      notificationsService.markAllAsRead.mockResolvedValue({
        success: true,
        message: 'All notifications marked as read successfully',
      })

      const result = await run(controller.markAllAsRead, makeCtx().ctx, reply)

      expect(notificationsService.markAllAsRead).toHaveBeenCalledWith(currentUser)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          message: 'All notifications marked as read successfully',
        },
      })
    })
  })

  // ───────────────────────── delete ─────────────────────────
  describe('delete', () => {
    it('returns 400 when the notification id is missing', async () => {
      const result = await run(controller.delete, makeCtx().ctx, reply)

      expect(asTagged(result)).toEqual({ type: 'bad-request', payload: missingIdPayload })
      expect(notificationsService.delete).not.toHaveBeenCalled()
    })

    it('returns 200 after deleting the notification', async () => {
      notificationsService.delete.mockResolvedValue({
        success: true,
        message: 'Notification deleted successfully',
      })

      const result = await run(
        controller.delete,
        makeCtx({ params: { notificationId } }).ctx,
        reply,
      )

      expect(notificationsService.delete).toHaveBeenCalledWith(currentUser, notificationId)
      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: {
          success: true,
          message: 'Notification deleted successfully',
        },
      })
    })

    it('propagates service exceptions without replying', async () => {
      notificationsService.delete.mockRejectedValue(new Error('Notification not found'))

      expect(
        run(controller.delete, makeCtx({ params: { notificationId } }).ctx, reply),
      ).rejects.toThrow('Notification not found')
      expect(reply.OK).not.toHaveBeenCalled()
    })
  })
})
