import { beforeEach, describe, expect, it, mock, type Mock } from 'bun:test'
import type { ContextHandler } from 'lykosjs'
import type { AuthenticationUser } from '../../users/schemas/user.schema'
import { SupportMessagesController } from '../support-messages.controller'
import type { SupportMessagesService } from '../support-messages.service'

// ───────────────────────── types ─────────────────────────

type Context = Parameters<ContextHandler>[0]
type Reply = Parameters<ContextHandler>[1]

interface SuccessResult {
  success: boolean
  message?: string
  data?: unknown
}

interface FakeSupportMessagesService {
  create: Mock<
    (
      currentUser: AuthenticationUser,
      conversationId: string,
      formData: FormData,
    ) => Promise<SuccessResult>
  >
  findAll: Mock<(currentUser: AuthenticationUser, conversationId: string) => Promise<SuccessResult>>
  markAllAsRead: Mock<
    (currentUser: AuthenticationUser, conversationId: string) => Promise<SuccessResult>
  >
  delete: Mock<(conversationId: string, messageId: string) => Promise<SuccessResult>>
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

const conversationId = 'conversation-1'
const messageId = 'message-1'

const currentUser = {
  id: 'user-1',
} as unknown as AuthenticationUser

const makeContext = (
  options: {
    params?: {
      conversationId?: string
      messageId?: string
    }
  } = {},
) => {
  const formData = new FormData()
  const readFormData = mock(async (): Promise<FormData> => formData)

  const ctx = {
    user: currentUser,
    params: options.params ?? {},
    formData: readFormData,
  } as unknown as Context

  return { ctx, readFormData, formData }
}

const tagged = (type: string) => mock((payload: unknown): Tagged => ({ type, payload }))

const asTagged = (result: unknown): Tagged => result as Tagged

const missingConversationPayload = {
  success: false,
  message: 'Support conversation ID is required',
}

const missingIdsPayload = {
  success: false,
  message: 'Support conversation ID and message ID are required.',
}

// ───────────────────────── tests ─────────────────────────

describe('SupportMessagesController', () => {
  let supportMessagesService: FakeSupportMessagesService
  let fakeReply: FakeReply
  let reply: Reply
  let controller: SupportMessagesController

  beforeEach(() => {
    supportMessagesService = {
      create: mock(async () => ({
        success: true,
        message: 'created',
        data: null,
      })),
      findAll: mock(async () => ({
        success: true,
        data: [],
      })),
      markAllAsRead: mock(async () => ({
        success: true,
        message: 'read',
        data: null,
      })),
      delete: mock(async () => ({
        success: true,
        message: 'deleted',
      })),
    }

    fakeReply = {
      OK: tagged('ok'),
      Created: tagged('created'),
      BadRequest: tagged('bad-request'),
    }

    reply = fakeReply as unknown as Reply

    controller = new SupportMessagesController(
      supportMessagesService as unknown as SupportMessagesService,
    )
  })

  // ───────────────────────── create ─────────────────────────

  describe('create', () => {
    it('returns 400 when the conversation ID is missing', async () => {
      const { ctx, readFormData } = makeContext()

      const result = await controller.create(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'bad-request',
        payload: missingConversationPayload,
      })

      expect(readFormData).not.toHaveBeenCalled()
      expect(supportMessagesService.create).not.toHaveBeenCalled()
    })

    it('passes the current user, conversation ID and form data to the service', async () => {
      const { ctx, formData } = makeContext({
        params: { conversationId },
      })

      await controller.create(ctx, reply)

      expect(supportMessagesService.create).toHaveBeenCalledWith(
        currentUser,
        conversationId,
        formData,
      )
    })

    it('returns 201 with the created message', async () => {
      const data = { id: messageId }
      const serviceResult = {
        success: true,
        message: 'Support message created successfully',
        data,
      }

      supportMessagesService.create.mockResolvedValue(serviceResult)

      const { ctx } = makeContext({
        params: { conversationId },
      })

      const result = await controller.create(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'created',
        payload: serviceResult,
      })
    })
  })

  // ───────────────────────── findAll ─────────────────────────

  describe('findAll', () => {
    it('returns 400 when the conversation ID is missing', async () => {
      const { ctx } = makeContext()

      const result = await controller.findAll(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'bad-request',
        payload: missingConversationPayload,
      })

      expect(supportMessagesService.findAll).not.toHaveBeenCalled()
    })

    it('passes the current user and conversation ID to the service', async () => {
      const { ctx } = makeContext({
        params: { conversationId },
      })

      await controller.findAll(ctx, reply)

      expect(supportMessagesService.findAll).toHaveBeenCalledWith(currentUser, conversationId)
    })

    it('returns the messages on success', async () => {
      const data = [{ id: messageId }]
      const serviceResult = {
        success: true,
        data,
      }

      supportMessagesService.findAll.mockResolvedValue(serviceResult)

      const { ctx } = makeContext({
        params: { conversationId },
      })

      const result = await controller.findAll(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: serviceResult,
      })
    })
  })

  // ───────────────────────── markAllAsRead ─────────────────────────

  describe('markAllAsRead', () => {
    it('returns 400 when the conversation ID is missing', async () => {
      const { ctx } = makeContext()

      const result = await controller.markAllAsRead(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'bad-request',
        payload: missingConversationPayload,
      })

      expect(supportMessagesService.markAllAsRead).not.toHaveBeenCalled()
    })

    it('passes the current user and conversation ID to the service', async () => {
      const { ctx } = makeContext({
        params: { conversationId },
      })

      await controller.markAllAsRead(ctx, reply)

      expect(supportMessagesService.markAllAsRead).toHaveBeenCalledWith(currentUser, conversationId)
    })

    it('returns the service message and data on success', async () => {
      const serviceResult = {
        success: true,
        message: 'All support messages marked as read successfully',
        data: [{ id: messageId }],
      }

      supportMessagesService.markAllAsRead.mockResolvedValue(serviceResult)

      const { ctx } = makeContext({
        params: { conversationId },
      })

      const result = await controller.markAllAsRead(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: serviceResult,
      })
    })
  })

  // ───────────────────────── delete ─────────────────────────

  describe('delete', () => {
    it('returns 400 when the conversation ID is missing', async () => {
      const { ctx } = makeContext({
        params: { messageId },
      })

      const result = await controller.delete(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'bad-request',
        payload: missingIdsPayload,
      })

      expect(supportMessagesService.delete).not.toHaveBeenCalled()
    })

    it('returns 400 when the message ID is missing', async () => {
      const { ctx } = makeContext({
        params: { conversationId },
      })

      const result = await controller.delete(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'bad-request',
        payload: missingIdsPayload,
      })

      expect(supportMessagesService.delete).not.toHaveBeenCalled()
    })

    it('passes the conversation ID and message ID to the service', async () => {
      const { ctx } = makeContext({
        params: { conversationId, messageId },
      })

      await controller.delete(ctx, reply)

      expect(supportMessagesService.delete).toHaveBeenCalledWith(conversationId, messageId)
    })

    it('returns 200 after deleting the message', async () => {
      const serviceResult = {
        success: true,
        message: 'Support message deleted successfully',
      }

      supportMessagesService.delete.mockResolvedValue(serviceResult)

      const { ctx } = makeContext({
        params: { conversationId, messageId },
      })

      const result = await controller.delete(ctx, reply)

      expect(asTagged(result)).toEqual({
        type: 'ok',
        payload: serviceResult,
      })
    })
  })
})
